import aiohttp
import asyncio
from fastapi import HTTPException
from src.kubernetes import tls, client, gateway, storageclasses
from src.models.computes import ComputeRegistryCreate
from kubernetes.aio.dynamic import DynamicClient
from src.kubernetes.storage import Storage
from src.database.models.computes import ComputeRegistry
from kubernetes.aio.client.exceptions import ApiException
from kubernetes.aio.config.config_exception import ConfigException

COMPUTE_INFRASTRUCTURE_UNAVAILABLE = "Compute infrastructure is unavailable; verify endpoints, credentials, and certificates"
VERIFICATION_TIMEOUT = 7


async def prepare(payload: ComputeRegistryCreate) -> ComputeRegistry:
    """Discover and verify an unpersisted Compute registration.

    Returns:
        The verified compute registry candidate, not yet persisted.

    Raises:
        HTTPException: With status 422 for invalid infrastructure configuration or 503 for unavailable infrastructure.

    """
    # Include cluster discovery and verification in the same deadline.
    try:
        async with asyncio.timeout(VERIFICATION_TIMEOUT):
            cluster, candidate = await _discover(payload)
            await _verify(cluster, candidate)

    # Discovery failures and the overall deadline use the same unavailable response.
    except (ApiException, aiohttp.ClientError, TimeoutError, OSError) as exc:
        raise HTTPException(status_code=503, detail=COMPUTE_INFRASTRUCTURE_UNAVAILABLE) from exc
    return candidate


async def _discover(payload: ComputeRegistryCreate) -> tuple[DynamicClient, ComputeRegistry]:
    """Resolve cluster-owned credentials and trust material before endpoint verification.

    Returns:
        The discovered cluster and unpersisted compute candidate.

    Raises:
        HTTPException: With status 422 for invalid storage or trust configuration.

    """
    try:
        cluster = await client.api(payload.kubeconfig)
    except (ConfigException, TypeError, ValueError) as exc:
        raise HTTPException(status_code=422, detail="Invalid Kubernetes configuration") from exc
    cluster_uid = await client.cluster_uid(cluster)
    try:
        database_storage_class = await storageclasses.resolve(cluster)
        credentials = await Storage.controller_credentials(cluster)
        gateway_certificate = await tls.certificate(cluster, "knative-serving", "longlink-gateway-tls")
        storage_certificate = await tls.certificate(cluster, "rustfs", "longlink-storage-tls")
    except (TypeError, ValueError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    candidate = ComputeRegistry(
        **payload.model_dump(),
        database_storage_class=database_storage_class,
        gateway_certificate=gateway_certificate,
        storage_certificate=storage_certificate,
        storage_access_key=credentials.access_key,
        storage_secret_key=credentials.secret_key,
        cluster_uid=cluster_uid,
    )
    return cluster, candidate


async def _verify(cluster: DynamicClient, candidate: ComputeRegistry) -> None:
    """Verify both discovered service endpoints without exposing provider failures.

    Raises:
        HTTPException: With status 503 when gateway or storage verification fails.

    """
    try:
        await gateway.verify(cluster, candidate.gateway_url, candidate.gateway_certificate)
        storage = Storage(candidate, cluster)
        await storage.verify()
    except Exception as exc:
        raise HTTPException(status_code=503, detail=COMPUTE_INFRASTRUCTURE_UNAVAILABLE) from exc
