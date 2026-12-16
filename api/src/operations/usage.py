import aiohttp
import asyncio
from uuid import UUID
from fastapi import HTTPException
from src.utils import s3
from sqlalchemy.exc import SQLAlchemyError
from src.kubernetes import client, databases
from botocore.exceptions import ClientError, BotoCoreError
from src.models.statuses import Status
from src.kubernetes.storage import Storage
from src.models.organizations import DatabaseState, OrganizationUsageUpdate
from src.database.models.computes import ComputeRegistry
from kubernetes.aio.client.exceptions import ApiException
from kubernetes.aio.dynamic.exceptions import NotFoundError
from src.database.models.organizations import Organization


async def storage_usage(compute: ComputeRegistry, organization_id: UUID) -> int:
    """Measure one Organization bucket with bounded I/O and stable availability errors.

    Returns:
        Current logical object usage in bytes.

    Raises:
        HTTPException: With status 503 if storage measurement fails or times out.

    """
    # Bound provider construction and the complete bucket scan.
    try:
        async with asyncio.timeout(15):
            credentials = s3.Credentials(compute.storage_access_key, compute.storage_secret_key)
            storage = s3.S3(compute.storage_endpoint, credentials, compute.storage_certificate)
            return await storage.usage(Storage.bucket_name(organization_id))
    except (TimeoutError, BotoCoreError, ClientError) as exc:
        raise HTTPException(status_code=503, detail="Storage resources unavailable") from exc


async def database_usage(organization: Organization, compute: ComputeRegistry) -> int:
    """Measure live PostgreSQL bytes without provisioning or repairing the database.

    Returns:
        The Organization database's schema and index usage in bytes.

    Raises:
        HTTPException: With status 503 if the database is unavailable or measurement fails.

    """
    # Usage reads never provision or repair an unavailable database.
    if organization.database_state != DatabaseState.available:
        raise HTTPException(status_code=503, detail="Database usage unavailable")

    # Bound tunnel establishment and measurement, releasing connections on every outcome.
    try:
        async with asyncio.timeout(15):
            cluster = await client.api(compute.kubeconfig)
            async with databases.connection(organization, cluster) as database:
                return await database.usage(organization.id)
    except (
        TimeoutError,
        OSError,
        RuntimeError,
        SQLAlchemyError,
        ApiException,
        aiohttp.ClientError,
    ) as exc:
        raise HTTPException(status_code=503, detail="Database usage unavailable") from exc


async def provisioned_database_storage(compute: ComputeRegistry, organization_id: UUID) -> int:
    """Observe provisioned database capacity, leaving missing-cluster policy to admission.

    Returns:
        The database Cluster's provisioned persistent storage in bytes.

    Raises:
        HTTPException: With status 503 if infrastructure discovery fails other than for a missing Cluster.
        NotFoundError: If the database Cluster does not exist.

    """
    # Bound provider observation without changing infrastructure.
    try:
        async with asyncio.timeout(15):
            cluster = await client.api(compute.kubeconfig)
            return await databases.provisioned_storage_bytes(cluster, organization_id)
    except NotFoundError:
        raise
    except (TimeoutError, OSError, ApiException, aiohttp.ClientError) as exc:
        raise HTTPException(status_code=503, detail="Database resources unavailable") from exc


async def validate_capacity(organization: Organization, compute: ComputeRegistry, payload: OrganizationUsageUpdate) -> None:
    """Reject desired capacity that cannot retain provisioned disks or stored files.

    Raises:
        HTTPException: With status 409 for an unsafe reduction or 503 for unavailable database resources.

    """
    try:
        provisioned = await provisioned_database_storage(compute, organization.id)
    except NotFoundError as exc:
        if organization.status != Status.failed or organization.provisioned_at is not None:
            raise HTTPException(status_code=503, detail="Database resources unavailable") from exc
        provisioned = 0
    if payload.database_storage_bytes < provisioned:
        raise HTTPException(status_code=409, detail="Database storage cannot be reduced below provisioned capacity")

    if payload.storage_bytes < organization.storage_bytes:
        used_bytes = await storage_usage(compute, organization.id)
        if payload.storage_bytes < used_bytes:
            raise HTTPException(status_code=409, detail="Storage capacity cannot be reduced below current usage")
