import json
import asyncio
from kr8s import NotFoundError
from uuid import UUID
from typing import TYPE_CHECKING, cast
from src.utils import postgres, templates
from contextlib import asynccontextmanager
from sqlalchemy import text
from src.kubernetes import tls, utils, namespace
from collections.abc import AsyncGenerator
from sqlalchemy.engine import URL
from importlib.resources import files
from kr8s.asyncio.objects import Pod, Secret, Service, ResourceQuota, new_class, object_from_spec
from src.database.models.organizations import Organization

if TYPE_CHECKING:
    from kr8s.asyncio import Api

ClusterResource = new_class("Cluster", "postgresql.cnpg.io/v1", asyncio=True, plural="clusters")
HIBERNATION_ANNOTATION = "cnpg.io/hibernation"
HIBERNATION_OWNER = "longlink.io/hibernation"


async def hibernated(api: "Api", organization_id: UUID) -> bool:
    """Observe provider sleep intent without waking or adopting manually stopped databases.

    Returns:
        Whether the CNPG Cluster carries the enabled hibernation annotation.

    """
    # A persisted sleeping state can precede the annotation write when its worker crashes.
    cluster = ClusterResource("database", namespace=namespace.database(organization_id), api=api)
    await cluster.refresh()
    return cluster.metadata.get("annotations", {}).get(HIBERNATION_ANNOTATION) == "on"


async def idle(api: "Api", organization: Organization) -> bool:
    """Exclude direct runtime clients and autonomous compute before shutdown.

    Returns:
        Whether no active workload or PostgreSQL client prevents hibernation.

    """
    # A live compute Pod can open SQL after this check, even without an API request.
    async for candidate in Pod.list(api=api, namespace=namespace.compute(organization.id)):
        pod = cast("Pod", candidate)
        phase = pod.raw.get("status", {}).get("phase")
        if not isinstance(phase, str) or phase not in {"Succeeded", "Failed"}:
            return False

    # Include idle connections: they can resume work without a new activity admission.
    async with connection(organization, api) as database, database.connection(organization.id.hex) as sql:
        result = await sql.execute(
            text(
                "SELECT EXISTS (SELECT 1 FROM pg_stat_activity "
                "WHERE datname = current_database() AND pid <> pg_backend_pid() AND backend_type = 'client backend')",
            ),
        )
        return not result.scalar_one()


async def hibernate(api: "Api", organization_id: UUID) -> bool:
    """Stop CNPG instances without changing the Cluster spec or retained PVCs.

    Returns:
        Whether LongLink owns the resulting hibernation, including an existing managed sleep.

    """
    # Do not adopt an operator's manually hibernated database.
    cluster = ClusterResource("database", namespace=namespace.database(organization_id), api=api)
    await cluster.refresh()
    annotations = cluster.metadata.get("annotations", {})
    if annotations.get(HIBERNATION_ANNOTATION) == "on":
        return annotations.get(HIBERNATION_OWNER) == "managed"

    # Optimistic concurrency prevents overwriting an external annotation change.
    await cluster.patch(
        [
            {"op": "test", "path": "/metadata/resourceVersion", "value": cluster.metadata["resourceVersion"]},
            {
                "op": "add",
                "path": "/metadata/annotations",
                "value": {**annotations, HIBERNATION_ANNOTATION: "on", HIBERNATION_OWNER: "managed"},
            },
        ],
        type="json",
    )
    return True


async def wake(api: "Api", organization_id: UUID) -> None:
    """Remove only LongLink-owned hibernation, preserving manually stopped clusters.

    Raises:
        RuntimeError: If the database was hibernated manually rather than by LongLink.

    """
    # Refresh ownership on every retry rather than trusting a persisted availability state.
    cluster = ClusterResource("database", namespace=namespace.database(organization_id), api=api)
    await cluster.refresh()
    annotations = cluster.metadata.get("annotations", {})
    if annotations.get(HIBERNATION_OWNER) != "managed":
        if annotations.get(HIBERNATION_ANNOTATION) == "on":
            msg = "Database is manually hibernated"
            raise RuntimeError(msg)
        return

    # Compare resourceVersion before removing only the managed sleep annotations.
    retained = {key: value for key, value in annotations.items() if key not in {HIBERNATION_ANNOTATION, HIBERNATION_OWNER}}
    await cluster.patch(
        [
            {"op": "test", "path": "/metadata/resourceVersion", "value": cluster.metadata["resourceVersion"]},
            {"op": "add", "path": "/metadata/annotations", "value": retained},
        ],
        type="json",
    )


def _allocation(storage_bytes: int, cpu_millicores: int, ram_bytes: int) -> tuple[dict[str, str], dict[str, dict[str, str]]]:
    """Build database quota and instance resources for bootstrap and resize.

    Returns:
        The namespace quota and instance resource requests and limits.

    """
    # Admit replacement work while keeping the instance's memory request bounded.
    quota = {
        "requests.storage": str(storage_bytes * 2),
        "requests.cpu": f"{cpu_millicores * 3}m",
        "limits.cpu": f"{cpu_millicores * 3}m",
        "requests.memory": str(ram_bytes * 3),
        "limits.memory": str(ram_bytes * 3),
    }
    resources = {
        "requests": {"cpu": f"{min(cpu_millicores, 50)}m", "memory": str(min(ram_bytes, 256 * 1024**2))},
        "limits": {"cpu": f"{cpu_millicores}m", "memory": str(ram_bytes)},
    }
    return quota, resources


async def apply(
    api: "Api",
    organization: Organization,
    storage_class: str,
) -> None:
    """Create the database boundary and submit the PostgreSQL cluster.

    Raises:
        ValueError: If any capacity is nonpositive or the requested persistent storage would shrink.

    """
    # Render the isolated database boundary before accessing Kubernetes.
    storage_bytes = organization.database_storage_bytes
    cpu_millicores = organization.database_cpu_millicores
    ram_bytes = organization.database_ram_bytes
    if min(storage_bytes, cpu_millicores, ram_bytes) <= 0:
        msg = "Database storage, CPU and RAM capacity must be positive"
        raise ValueError(msg)
    database_namespace = namespace.database(organization.id)
    existing = ClusterResource("database", namespace=database_namespace, api=api)
    try:
        await existing.refresh()
    except NotFoundError:
        pass
    else:
        if utils.quantity(existing.spec["storage"]["size"]) > storage_bytes:
            msg = "Database persistent storage cannot be reduced"
            raise ValueError(msg)

        # The Organization reconciler orders existing compute changes against the app remainder.
        return

    # Only a missing cluster permits bootstrap credentials and initial database manifests.
    quota, resources = _allocation(storage_bytes, cpu_millicores, ram_bytes)
    documents = templates.readyml_list(
        files("src").joinpath(".static", "kubernetes", "database.yml"),
        namespace=database_namespace,
        compute_namespace=namespace.compute(organization.id),
        storage_class=json.dumps(storage_class),
        storage_bytes=storage_bytes,
        quota=json.dumps({"pods": "3", "persistentvolumeclaims": "2", **quota}),
        resources=json.dumps(resources),
    )

    # Establish independent database quota and ingress before CNPG creates any Pods.
    cluster_document = next(document for document in documents if document.get("kind") == "Cluster")
    for document in documents:
        if document is cluster_document:
            continue
        resource = object_from_spec(document, api=api)
        await utils.apply(resource)

    # Keep the database superuser credential in its dedicated namespace.
    secret = Secret(
        {
            "metadata": {"name": "database-superuser", "namespace": database_namespace},
            "type": "kubernetes.io/basic-auth",
            "stringData": {"username": "postgres", "password": organization.database_password},
        },
        api=api,
    )
    await utils.apply(secret)
    cluster = ClusterResource(cluster_document, api=api)

    await utils.apply(cluster)


async def resize(api: "Api", organization_id: UUID, *, storage_bytes: int, cpu_millicores: int, ram_bytes: int) -> None:
    """Reconcile running database resources without shrinking persistent storage.

    Raises:
        ValueError: If any capacity is nonpositive or the requested persistent storage would shrink.

    """
    # Reject unsafe PVC shrink before mutating any quota or database configuration.
    if min(storage_bytes, cpu_millicores, ram_bytes) <= 0:
        msg = "Database storage, CPU and RAM capacity must be positive"
        raise ValueError(msg)
    database_namespace = namespace.database(organization_id)
    cluster = ClusterResource("database", namespace=database_namespace, api=api)
    await cluster.refresh()
    if utils.quantity(cluster.spec["storage"]["size"]) > storage_bytes:
        msg = "Database persistent storage cannot be reduced"
        raise ValueError(msg)

    # Admit replacement Pods and PVC expansion before updating the live CNPG cluster.
    capacity, resources = _allocation(storage_bytes, cpu_millicores, ram_bytes)
    quota = ResourceQuota("longlink-database", namespace=database_namespace, api=api)
    await quota.patch({"spec": {"hard": capacity}})
    await cluster.patch({"spec": {"storage": {"size": str(storage_bytes)}, "resources": resources}})


async def provisioned_storage_bytes(api: "Api", organization_id: UUID) -> int:
    """Read the current persistent allocation before accepting a capacity update.

    Returns:
        The CNPG Cluster's configured persistent storage size in bytes.

    """
    # Preserve historic binary allocations exactly when validating decimal-byte requests.
    cluster = ClusterResource("database", namespace=namespace.database(organization_id), api=api)
    await cluster.refresh()
    return int(utils.quantity(cluster.spec["storage"]["size"]))


async def wait_ready(api: "Api", organization_id: UUID) -> None:
    """Wait for cluster readiness and the expected ready, nonterminating database Pods."""
    # Observe readiness without changing externally managed hibernation.
    database_namespace = namespace.database(organization_id)
    cluster = ClusterResource("database", namespace=database_namespace, api=api)
    async with asyncio.timeout(2 * 60):
        # Hibernation annotations alone do not prove that PostgreSQL is accepting traffic.
        while True:
            await cluster.refresh()
            status = cluster.raw.get("status", {})
            conditions = status.get("conditions", [])

            # False hibernation conditions still mean shutdown; after removal, verify live Pod state too.
            if not (
                cluster.metadata.get("deletionTimestamp") is None
                and status.get("readyInstances") == cluster.spec["instances"]
                and any(condition.get("type") == "Ready" and condition.get("status") == "True" for condition in conditions)
                and not any(condition.get("type") == "cnpg.io/hibernation" for condition in conditions)
            ):
                await asyncio.sleep(1)
                continue

            # Controller conditions must be confirmed by ready instance Pods.
            ready_pods = 0
            async for candidate in Pod.list(
                api=api,
                namespace=database_namespace,
                label_selector={"cnpg.io/cluster": "database", "cnpg.io/podRole": "instance"},
            ):
                pod = cast("Pod", candidate)

                # Require a live, non-terminating instance Pod.
                pod_status = pod.raw.get("status", {})
                if (
                    pod.metadata.get("deletionTimestamp") is not None
                    or pod_status.get("phase") != "Running"
                    # Pod readiness must be explicitly acknowledged.
                    or not any(
                        condition.get("type") == "Ready" and condition.get("status") == "True"
                        for condition in pod_status.get("conditions", [])
                    )
                ):
                    break

                # An old ready Pod cannot acknowledge a just-updated database allocation.
                desired_resources = cluster.spec.get("resources", {})
                if desired_resources:
                    postgres_container = next(
                        (container for container in pod.spec.get("containers", []) if container.get("name") == "postgres"),
                        None,
                    )
                    if postgres_container is None:
                        break
                    actual_resources = postgres_container.get("resources", {})
                    if any(
                        utils.quantity(actual_resources.get(section, {}).get(resource, "0")) != utils.quantity(capacity)
                        for section, allocations in desired_resources.items()
                        for resource, capacity in allocations.items()
                    ):
                        break
                ready_pods += 1
            else:
                # Every configured PostgreSQL instance must be ready.
                if ready_pods == cluster.spec["instances"]:
                    return
            await asyncio.sleep(1)


@asynccontextmanager
async def connection(organization: Organization, api: "Api", *, ca_certificate: str | None = None) -> AsyncGenerator[postgres.Postgres]:
    """Own a private PostgreSQL tunnel using the caller's CA snapshot or a fresh cluster lookup.

    Yields:
        A PostgreSQL adapter bound to the verified private tunnel for this scope.

    """
    # Refresh the selector before kr8s resolves a ready Pod for the private database tunnel.
    service = Service("database-rw", namespace=namespace.database(organization.id), api=api)
    await service.refresh()
    async with service.portforward(5432, local_port="auto") as port:
        # Preserve the cluster DNS hostname for certificate verification even through a local tunnel.
        if ca_certificate is None:
            ca_certificate = await certificate(api, organization.id)
        url = URL.create(
            "postgresql+psycopg",
            host=namespace.database_hostname(organization.id),
            port=port,
            username="postgres",
            password=organization.database_password,
            # Connect through the tunnel while validating the cluster hostname.
            query={"hostaddr": "127.0.0.1"},
        )
        yield postgres.Postgres(url, certificate=ca_certificate)


async def certificate(api: "Api", organization_id: UUID) -> str:
    """Read the CNPG-generated server CA as PEM text, not a filesystem path.

    Returns:
        The Organization database's PEM-encoded CA certificate.

    """
    # CNPG's default server CA Secret is named after its Cluster.
    return await tls.certificate(api, namespace.database(organization_id), "database-ca", entry="ca.crt")
