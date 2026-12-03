import httpx
import asyncio
from kr8s import ServerError, NotFoundError, APITimeoutError, ConnectionClosedError
from uuid import UUID
from fastapi import HTTPException
from src.utils import s3
from sqlalchemy.exc import SQLAlchemyError
from src.kubernetes import client, databases
from botocore.exceptions import ClientError, BotoCoreError
from src.kubernetes.storage import Storage
from src.models.organizations import DatabaseState
from src.database.models.computes import ComputeRegistry
from src.database.models.organizations import Organization


async def storage_usage(compute: ComputeRegistry, organization_id: UUID) -> int:
    """Measure one Organization bucket with bounded I/O and stable availability errors."""

    # Bound provider construction and the complete bucket scan.
    try:
        async with asyncio.timeout(15):
            credentials = s3.Credentials(compute.storage_access_key, compute.storage_secret_key)
            storage = s3.S3(compute.storage_endpoint, credentials, compute.storage_certificate)
            return await storage.usage(Storage.bucket_name(organization_id))
    except (TimeoutError, BotoCoreError, ClientError) as exc:
        raise HTTPException(status_code=503, detail="Storage resources unavailable") from exc


async def database_usage(organization: Organization, compute: ComputeRegistry) -> int:
    """Measure live PostgreSQL bytes without provisioning or repairing the database."""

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
        ServerError,
        NotFoundError,
        APITimeoutError,
        ConnectionClosedError,
        httpx.HTTPError,
    ) as exc:
        raise HTTPException(status_code=503, detail="Database usage unavailable") from exc


async def provisioned_database_storage(compute: ComputeRegistry, organization_id: UUID) -> int:
    """Observe provisioned database capacity, leaving missing-cluster policy to admission."""

    # Bound provider observation without changing infrastructure.
    try:
        async with asyncio.timeout(15):
            cluster = await client.api(compute.kubeconfig)
            return await databases.provisioned_storage_bytes(cluster, organization_id)
    except (TimeoutError, OSError, ServerError, APITimeoutError, ConnectionClosedError, httpx.HTTPError) as exc:
        raise HTTPException(status_code=503, detail="Database resources unavailable") from exc
