import json
import base64
from http import HTTPStatus
from uuid import UUID
from fastapi import HTTPException
from src.utils import images
from src.kubernetes import namespace, resources
from src.models.types import Image
from src.models.metadata import InspectedImage
from src.database.session import session_scope
from src.database.services import registries
from kubernetes.aio.dynamic import DynamicClient
from src.database.models.registries import RegistryConnection

REGISTRY_LABEL = "longlink.io/registry-connection-id"


async def inspect(organization_id: UUID, image: Image) -> InspectedImage:
    """Inspect anonymously first, then try tenant-owned credentials outside a database session.

    Returns:
        The immutable image metadata and the successful registry connection UUID, or None for anonymous access.

    Raises:
        HTTPException: If inspection fails; denied credentials produce status 403 after all eligible connections are tried.

    """
    # Public images must not depend on saved credentials; retry only registry access denials.
    try:
        metadata = await images.required_metadata(image)

    # Retry only GHCR authorization failures with tenant-owned credentials.
    except HTTPException as exc:
        if exc.status_code != HTTPStatus.FORBIDDEN or image.registry != RegistryConnection.host:
            raise
    else:
        return metadata, None

    # Release the credential-selection session before registry I/O.
    async with session_scope() as session:
        connections = await registries.credentials(session, organization_id)

    # Stop on a successful lookup or a non-authentication error, never masking invalid metadata.
    for connection in connections:
        try:
            metadata = await images.required_metadata(image, connection)

        # Do not mask registry or metadata failures with another credential attempt.
        except HTTPException as exc:
            if exc.status_code != HTTPStatus.FORBIDDEN:
                raise
        else:
            return metadata, connection.id

    # Report a stable access error after every eligible credential has been denied.
    raise HTTPException(status_code=403, detail="Registry denied image access. Check package permissions and registry credentials.")


async def synchronize(api: DynamicClient, organization_id: UUID) -> None:
    """Own the transaction that serializes registry credentials and shared pull secrets."""
    # Never let an older deployment overwrite a newly rotated registry credential.
    async with session_scope() as session:
        await registries.lock(session, organization_id)
        connections = await registries.credentials(session, organization_id)
        compute_namespace = namespace.compute(organization_id)

        # Shared connection names let retained Knative revisions use rotated credentials.
        active = set()
        for connection in connections:
            secret_name = namespace.registry_secret(connection.id)
            active.add(secret_name)
            authentication = base64.b64encode(f"{connection.username}:{connection.credential}".encode()).decode()
            await resources.apply(
                api,
                resources.SECRETS,
                {
                    "metadata": {"name": secret_name, "namespace": compute_namespace, "labels": {REGISTRY_LABEL: str(connection.id)}},
                    "type": "kubernetes.io/dockerconfigjson",
                    "stringData": {".dockerconfigjson": json.dumps({"auths": {connection.host: {"auth": authentication}}})},
                },
            )

        # Delete only secrets for explicitly removed, unused connections.
        listed = await api.get(resources.SECRETS, namespace=compute_namespace, label_selector=REGISTRY_LABEL, serializer=resources.raw)
        for secret in listed["items"]:
            name = secret["metadata"]["name"]
            if name not in active:
                await api.delete(resources.SECRETS, namespace=compute_namespace, name=name, serializer=resources.raw)
