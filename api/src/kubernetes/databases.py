import json
import asyncio
from uuid import UUID
from typing import TYPE_CHECKING, Any
from src.utils import postgres, templates
from contextlib import asynccontextmanager
from sqlalchemy import text
from src.kubernetes import tls, pods, namespace, resources
from collections.abc import AsyncGenerator
from sqlalchemy.engine import URL
from importlib.resources import files
from kubernetes.utils.quantity import parse_quantity
from src.kubernetes.forwarding import portforward
from kubernetes.aio.dynamic.exceptions import NotFoundError
from src.database.models.organizations import Organization

if TYPE_CHECKING:
    from kubernetes.aio.dynamic import DynamicClient

HIBERNATION_ANNOTATION = "cnpg.io/hibernation"
HIBERNATION_OWNER = "longlink.io/hibernation"


async def _load_cluster(api: "DynamicClient", organization_id: UUID) -> dict[str, Any]:
    """Read the current CNPG database state.

    Returns:
        The refreshed Cluster in the Organization's database namespace.

    """
    return await api.get(resources.CLUSTERS, name="database", namespace=namespace.database(organization_id), serializer=resources.raw)


async def hibernated(api: "DynamicClient", organization_id: UUID) -> bool:
    """Observe provider sleep intent without waking or adopting manually stopped databases.

    Returns:
        Whether the CNPG Cluster carries the enabled hibernation annotation.

    """
    # A persisted sleeping state can precede the annotation write when its worker crashes.
    cluster = await _load_cluster(api, organization_id)
    return cluster["metadata"].get("annotations", {}).get(HIBERNATION_ANNOTATION) == "on"


async def idle(api: "DynamicClient", organization: Organization) -> bool:
    """Exclude direct runtime clients and autonomous compute before shutdown.

    Returns:
        Whether no active workload or PostgreSQL client prevents hibernation.

    """
    # A live compute Pod can open SQL after this check, even without an API request.
    if next(await pods.active(api, namespace.compute(organization.id)), None) is not None:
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


async def _patch_annotations(api: "DynamicClient", metadata: dict[str, Any], annotations: dict[str, str]) -> None:
    """Replace annotations only if the observed Cluster version is still current."""
    await api.patch(
        resources.CLUSTERS,
        name=metadata["name"],
        namespace=metadata["namespace"],
        body=[
            {"op": "test", "path": "/metadata/resourceVersion", "value": metadata["resourceVersion"]},
            {"op": "add", "path": "/metadata/annotations", "value": annotations},
        ],
        content_type="application/json-patch+json",
        serializer=resources.raw,
    )


async def hibernate(api: "DynamicClient", organization_id: UUID) -> bool:
    """Stop CNPG instances without changing the Cluster spec or retained PVCs.

    Returns:
        Whether LongLink owns the resulting hibernation, including an existing managed sleep.

    """
    # Do not adopt an operator's manually hibernated database.
    cluster = await _load_cluster(api, organization_id)
    annotations = cluster["metadata"].get("annotations", {})
    if annotations.get(HIBERNATION_ANNOTATION) == "on":
        return annotations.get(HIBERNATION_OWNER) == "managed"

    await _patch_annotations(api, cluster["metadata"], {**annotations, HIBERNATION_ANNOTATION: "on", HIBERNATION_OWNER: "managed"})
    return True


async def wake(api: "DynamicClient", organization_id: UUID) -> None:
    """Remove only LongLink-owned hibernation, preserving manually stopped clusters.

    Raises:
        RuntimeError: If the database was hibernated manually rather than by LongLink.

    """
    # Refresh ownership on every retry rather than trusting a persisted availability state.
    cluster = await _load_cluster(api, organization_id)
    annotations = cluster["metadata"].get("annotations", {})
    if annotations.get(HIBERNATION_OWNER) != "managed":
        if annotations.get(HIBERNATION_ANNOTATION) == "on":
            msg = "Database is manually hibernated"
            raise RuntimeError(msg)
        return

    retained = {key: value for key, value in annotations.items() if key not in {HIBERNATION_ANNOTATION, HIBERNATION_OWNER}}
    await _patch_annotations(api, cluster["metadata"], retained)


def _allocation(storage_bytes: int, cpu_millicores: int, ram_bytes: int) -> tuple[dict[str, str], dict[str, dict[str, str]]]:
    """Build database quota and instance resources for bootstrap and resize.

    Returns:
        The namespace quota and instance resource requests and limits.

    Raises:
        ValueError: If any capacity is nonpositive.

    """
    if min(storage_bytes, cpu_millicores, ram_bytes) <= 0:
        msg = "Database storage, CPU and RAM capacity must be positive"
        raise ValueError(msg)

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


def _validate_storage(cluster: dict[str, Any], storage_bytes: int) -> None:
    """Reject a reduction before mutating the database or its quota.

    Raises:
        ValueError: If the requested size is below the current allocation.

    """
    if parse_quantity(cluster["spec"]["storage"]["size"]) > storage_bytes:
        msg = "Database persistent storage cannot be reduced"
        raise ValueError(msg)


async def apply(
    api: "DynamicClient",
    organization: Organization,
    storage_class: str,
) -> None:
    """Create the database boundary and submit the PostgreSQL cluster."""
    storage_bytes = organization.database_storage_bytes
    quota, instance = _allocation(storage_bytes, organization.database_cpu_millicores, organization.database_ram_bytes)
    try:
        existing = await _load_cluster(api, organization.id)
    except NotFoundError:
        pass
    else:
        _validate_storage(existing, storage_bytes)
        # The Organization reconciler orders existing compute changes against the app remainder.
        return

    # Only a missing cluster permits bootstrap credentials and initial database manifests.
    database_namespace = namespace.database(organization.id)
    boundary, limits, policy, cluster_document = templates.readyml_list(
        files("src").joinpath(".static", "kubernetes", "database.yml"),
        namespace=database_namespace,
        compute_namespace=namespace.compute(organization.id),
        storage_class=json.dumps(storage_class),
        storage_bytes=storage_bytes,
        quota=json.dumps({"pods": "3", "persistentvolumeclaims": "2", **quota}),
        resources=json.dumps(instance),
    )

    # Establish independent database quota and ingress before CNPG creates any Pods.
    await resources.apply(api, resources.NAMESPACES, boundary)
    await resources.apply(api, resources.QUOTAS, limits)
    await resources.apply(api, resources.POLICIES, policy)

    # Keep the database superuser credential in its dedicated namespace.
    await resources.apply(
        api,
        resources.SECRETS,
        {
            "metadata": {"name": "database-superuser", "namespace": database_namespace},
            "type": "kubernetes.io/basic-auth",
            "stringData": {"username": "postgres", "password": organization.database_password},
        },
    )
    await resources.apply(api, resources.CLUSTERS, cluster_document)


async def resize(api: "DynamicClient", organization_id: UUID, *, storage_bytes: int, cpu_millicores: int, ram_bytes: int) -> None:
    """Reconcile running database resources without shrinking persistent storage."""
    # Reject unsafe PVC shrink before mutating any quota or database configuration.
    capacity, instance = _allocation(storage_bytes, cpu_millicores, ram_bytes)
    cluster = await _load_cluster(api, organization_id)
    _validate_storage(cluster, storage_bytes)

    # Admit replacement Pods and PVC expansion before updating the live CNPG cluster.
    database_namespace = namespace.database(organization_id)
    await api.patch(
        resources.QUOTAS,
        name="longlink-database",
        namespace=database_namespace,
        body={"spec": {"hard": capacity}},
        content_type=resources.MERGE_PATCH,
        serializer=resources.raw,
    )
    await api.patch(
        resources.CLUSTERS,
        name="database",
        namespace=database_namespace,
        body={"spec": {"storage": {"size": str(storage_bytes)}, "resources": instance}},
        content_type=resources.MERGE_PATCH,
        serializer=resources.raw,
    )


async def provisioned_storage_bytes(api: "DynamicClient", organization_id: UUID) -> int:
    """Read the current persistent allocation before accepting a capacity update.

    Returns:
        The CNPG Cluster's configured persistent storage size in bytes.

    """
    # Preserve historic binary allocations exactly when validating decimal-byte requests.
    cluster = await _load_cluster(api, organization_id)
    return int(parse_quantity(cluster["spec"]["storage"]["size"]))


def _instance_ready(pod: dict[str, Any], desired_resources: dict[str, dict[str, str]]) -> bool:
    """Check a PostgreSQL instance against the current allocation.

    Returns:
        Whether the Pod is live, ready and running with the requested resources.

    """
    if pod.get("status", {}).get("phase") != "Running" or not pods.ready(pod):
        return False
    if not desired_resources:
        return True

    postgres_container = next((container for container in pod["spec"].get("containers", []) if container.get("name") == "postgres"), None)
    if postgres_container is None:
        return False
    actual_resources = postgres_container.get("resources", {})
    return all(
        parse_quantity(actual_resources.get(section, {}).get(resource, "0")) == parse_quantity(capacity)
        for section, allocations in desired_resources.items()
        for resource, capacity in allocations.items()
    )


async def wait_ready(api: "DynamicClient", organization_id: UUID) -> None:
    """Wait for cluster readiness and the expected ready, nonterminating database Pods."""
    # Observe readiness without changing externally managed hibernation.
    database_namespace = namespace.database(organization_id)
    async with asyncio.timeout(2 * 60):
        # Hibernation annotations alone do not prove that PostgreSQL is accepting traffic.
        while True:
            cluster = await _load_cluster(api, organization_id)
            status = cluster.get("status", {})
            spec = cluster["spec"]
            conditions = status.get("conditions", [])

            # False hibernation conditions still mean shutdown; after removal, verify live Pod state too.
            if not (
                cluster["metadata"].get("deletionTimestamp") is None
                and status.get("readyInstances") == spec["instances"]
                and "Ready" in resources.true_conditions(status)
                and not any(condition.get("type") == HIBERNATION_ANNOTATION for condition in conditions)
            ):
                await asyncio.sleep(1)
                continue

            # Controller conditions must be confirmed by ready instance Pods.
            result = await api.get(
                resources.PODS,
                namespace=database_namespace,
                label_selector="cnpg.io/cluster=database,cnpg.io/podRole=instance",
                serializer=resources.raw,
            )
            instances = result["items"]
            if len(instances) == spec["instances"] and all(_instance_ready(pod, spec.get("resources", {})) for pod in instances):
                return
            await asyncio.sleep(1)


@asynccontextmanager
async def connection(
    organization: Organization,
    api: "DynamicClient",
    *,
    ca_certificate: str | None = None,
) -> AsyncGenerator[postgres.Postgres]:
    """Own a private PostgreSQL tunnel using the caller's CA snapshot or a fresh cluster lookup.

    Yields:
        A PostgreSQL adapter bound to the verified private tunnel for this scope.

    """
    # Resolve the current primary before opening the private database tunnel.
    async with portforward(api, namespace.database(organization.id), "database-rw", 5432) as port:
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


async def certificate(api: "DynamicClient", organization_id: UUID) -> str:
    """Read the CNPG-generated server CA as PEM text, not a filesystem path.

    Returns:
        The Organization database's PEM-encoded CA certificate.

    """
    # CNPG's default server CA Secret is named after its Cluster.
    return await tls.certificate(api, namespace.database(organization_id), "database-ca", entry="ca.crt")
