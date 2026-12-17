import secrets
from uuid import UUID
from typing import TYPE_CHECKING
from datetime import UTC, datetime
from sqlmodel import col
from src.utils import s3
from sqlalchemy import delete as sql_delete
from sqlalchemy import update
from src.kubernetes import client, namespace
from src.kubernetes import databases as database_resources
from src.kubernetes import solutions as solution_resources
from src.operations import registries, hibernation
from src.models.statuses import Status
from src.database.session import session_scope
from src.database.services import solutions, organizations
from src.kubernetes.storage import Storage
from src.models.organizations import solution_cpu_millicores
from src.database.models.computes import ComputeRegistry
from src.database.models.solutions import Revision, Solution
from src.database.models.organizations import Organization

if TYPE_CHECKING:
    from kubernetes.aio.dynamic import DynamicClient


async def _provision_credentials(
    solution: Solution,
    organization: Organization,
    compute: ComputeRegistry,
    cluster: "DynamicClient",
    database_certificate: str,
) -> dict[str, str]:
    """Provision the Solution's storage account and database schema.

    Returns:
        Credentials for the two provider accounts.

    """
    database_password = secrets.token_urlsafe(24)
    storage = Storage(compute, cluster)
    credentials = await storage.service_account(organization.id, solution.id)
    async with database_resources.connection(organization, cluster, ca_certificate=database_certificate) as database:
        database_username = await database.solution_schema(organization.id, solution.id, database_password)
    return {
        "LONGLINK_DATABASE_PASSWORD": database_password,
        "LONGLINK_DATABASE_USERNAME": database_username,
        "LONGLINK_STORAGE_PASSWORD": credentials.secret_key,
        "LONGLINK_STORAGE_USERNAME": credentials.access_key,
    }


async def deploy(revision_id: UUID) -> None:
    """Deploy the desired Solution revision."""
    # Resolve the exact lifecycle target and its immutable infrastructure assignments.
    async with session_scope() as session:
        target = await organizations.deployment_target(session, revision_id)
        if target is None:
            return
        revision, solution, organization, compute = target
        if revision.id != solution.effective_revision_id:
            return
        if not await solutions.update_active(session, solution.id, status=Status.creating):
            return
        await session.commit()

    # Wake retained PostgreSQL before schema provisioning or workload startup.
    await hibernation.ensure_ready(organization.id)

    # Organization reconciliation owns bucket provisioning and quota admission.
    cluster = await client.api(compute.kubeconfig)

    # Use one current CA snapshot for SQL provisioning and workload rendering in this attempt.
    database_certificate = await database_resources.certificate(cluster, organization.id)

    # Infrastructure owns these settings, including optional trust removed since an earlier deployment.
    infrastructure_environment = {
        "LONGLINK_ENV": "production",
        "LONGLINK_DATABASE_HOST": namespace.database_hostname(organization.id),
        "LONGLINK_DATABASE_NAME": organization.id.hex,
        "LONGLINK_DATABASE_PORT": "5432",
        "LONGLINK_DATABASE_SCHEMA": solution.id.hex,
        "LONGLINK_STORAGE_BUCKET": Storage.bucket_name(organization.id),
        "LONGLINK_STORAGE_PREFIX": s3.solution_prefix(solution.id),
        "LONGLINK_STORAGE_REGION": "us-east-1",
        # Workloads always reach object storage through the cluster-local TLS proxy.
        "LONGLINK_STORAGE_ENDPOINT_URL": "https://longlink-storage.rustfs.svc:443",
        "LONGLINK_DATABASE_CERTIFICATE": database_certificate,
        "LONGLINK_STORAGE_CERTIFICATE": compute.storage_certificate or None,
    }
    runtime_secrets = {name: value for name, value in solution.secrets.items() if name not in infrastructure_environment}
    if "LONGLINK_DATABASE_PASSWORD" not in runtime_secrets:
        runtime_secrets.update(await _provision_credentials(solution, organization, compute, cluster, database_certificate))
    if "LONGLINK_IDENTITY_SECRET" not in runtime_secrets:
        runtime_secrets["LONGLINK_IDENTITY_SECRET"] = secrets.token_urlsafe(32)

    # Persist generated credentials when the runtime contract changed.
    if runtime_secrets != solution.secrets:
        async with session_scope() as session:
            if not await solutions.update_active(session, solution.id, secrets=runtime_secrets):
                return
            await session.commit()

    # Apply the captured desired release so reconciliation repairs workload drift.
    if revision.registry_connection_id is not None:
        await registries.synchronize(cluster, organization.id)
    runtime_environment = {
        **revision.envs,
        **runtime_secrets,
        **{name: value for name, value in infrastructure_environment.items() if value is not None},
    }
    await solution_resources.apply(
        cluster,
        organization.id,
        revision,
        runtime_environment,
        cpu_millicores=solution_cpu_millicores(organization.compute_cpu_millicores),
    )

    # Publish the applied release only after workload readiness.
    async with session_scope() as session:
        if not await solutions.update_active(session, solution.id, status=Status.running, deployed_revision_id=revision.id):
            return
        if revision.deployed_at is None:
            await session.execute(update(Revision).where(col(Revision.id) == revision.id).values(deployed_at=datetime.now(UTC)))
        await session.commit()


async def delete(solution_id: UUID) -> None:
    """Delete the Solution workload, schema, and credentials."""
    # An absent tombstone means a previous execution completed cleanup.
    async with session_scope() as session:
        target = await organizations.solution_cleanup_infrastructure(session, solution_id)
        if target is None:
            return
        organization, compute = target

    # Wake retained PostgreSQL before removing the workload or its schema.
    await hibernation.ensure_ready(organization.id)

    # Remove Solution Kubernetes resources before revoking provider credentials.
    cluster = await client.api(compute.kubeconfig)
    await solution_resources.delete(cluster, organization.id, solution_id)
    async with database_resources.connection(organization, cluster) as database:
        await database.delete_solution_schema(organization.id, solution_id)

    # Revoke the service account before owner credentials remove its private objects.
    storage = Storage(compute, cluster)
    await storage.delete_solution(organization.id, solution_id)

    # Purge the locked tombstone only after all external resources are absent.
    async with session_scope() as session:
        await session.execute(
            update(Solution).where(col(Solution.id) == solution_id).values(desired_revision_id=None, deployed_revision_id=None),
        )
        await session.execute(sql_delete(Solution).where(col(Solution.id) == solution_id))
        await session.commit()
