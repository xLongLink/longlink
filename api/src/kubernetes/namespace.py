import asyncio
from uuid import UUID
from contextlib import suppress
from src.kubernetes import resources
from kubernetes.aio.dynamic import DynamicClient
from kubernetes.aio.dynamic.exceptions import NotFoundError


async def delete(api: DynamicClient, name: str) -> None:
    """Delete one Namespace and wait until Kubernetes reports its absence."""
    with suppress(NotFoundError):
        await api.delete(resources.NAMESPACES, name=name, serializer=resources.raw)
        async with asyncio.timeout(600):
            while True:
                await api.get(resources.NAMESPACES, name=name, serializer=resources.raw)
                await asyncio.sleep(1)


def compute(organization_id: UUID) -> str:
    """Return the Kubernetes namespace for one Organization's Solution workloads.

    Returns:
        The Organization's deterministic compute namespace name.

    """
    return f"longlink-compute-{organization_id.hex}"


def registry_secret(connection_id: UUID) -> str:
    """Name the image pull Secret shared by revisions using this connection.

    Returns:
        The connection's stable Secret name.

    """
    return f"registry-{connection_id}"


def database(organization_id: UUID) -> str:
    """Return the Kubernetes namespace for one Organization's database cluster.

    Returns:
        The Organization's deterministic database namespace name.

    """
    return f"longlink-database-{organization_id.hex}"


def database_hostname(organization_id: UUID) -> str:
    """Return the private DNS hostname for one Organization's writable database Service.

    Returns:
        The fully qualified in-cluster hostname of the writable database Service.

    """
    return f"database-rw.{database(organization_id)}.svc.cluster.local"


def solution_hostname(organization_id: UUID, solution_id: UUID) -> str:
    """Return the private DNS hostname for one Solution Knative Service.

    Returns:
        The Solution Service's fully qualified in-cluster hostname.

    """
    return f"solution-{solution_id}.{compute(organization_id)}.svc.cluster.local"
