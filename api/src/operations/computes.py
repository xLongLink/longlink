import asyncio
from kr8s import ServerError, NotFoundError
from fastapi import HTTPException
from src.kubernetes import tls, gateway, storageclasses
from src.models.computes import ComputeRegistryCreate
from src.kubernetes.client import Kubernetes
from src.kubernetes.storage import Storage
from src.database.models.computes import ComputeRegistry


async def prepare(payload: ComputeRegistryCreate) -> ComputeRegistry:
    """Discover and verify an unpersisted Compute registration."""

    # Include cluster discovery and verification in the same deadline.
    cluster = Kubernetes(payload.kubeconfig)
    try:
        async with asyncio.timeout(7):
            # Verify cluster identity before accepting its service endpoints.
            cluster_uid = await cluster.cluster_uid()
            try:
                # Reject invalid storage and trust configuration before endpoint verification.
                database_storage_class = await storageclasses.resolve(cluster)
                credentials = await Storage.controller_credentials(cluster)
                gateway_certificate = await tls.certificate(cluster, "knative-serving", "longlink-gateway-tls")
                storage_certificate = await tls.certificate(cluster, "rustfs", "longlink-storage-tls")
            except ValueError as exc:
                raise HTTPException(status_code=422, detail=str(exc)) from exc

            # Preserve discovered credentials and trust material for verification and persistence.
            candidate = ComputeRegistry(
                **payload.model_dump(),
                database_storage_class=database_storage_class,
                gateway_certificate=gateway_certificate,
                storage_certificate=storage_certificate,
                storage_access_key=credentials.access_key,
                storage_secret_key=credentials.secret_key,
                cluster_uid=cluster_uid,
            )

            # Any endpoint verification failure means unavailable infrastructure.
            try:
                await gateway.verify(cluster, candidate.gateway_url, candidate.gateway_certificate)
                storage = Storage(candidate, cluster)
                await storage.verify()
            except Exception as exc:
                raise HTTPException(
                    status_code=503, detail="Compute infrastructure is unavailable; verify endpoints, credentials, and certificates"
                ) from exc

    # Discovery failures and the overall deadline use the same unavailable response.
    except (NotFoundError, ServerError, TimeoutError, OSError) as exc:
        raise HTTPException(
            status_code=503, detail="Compute infrastructure is unavailable; verify endpoints, credentials, and certificates"
        ) from exc
    return candidate
