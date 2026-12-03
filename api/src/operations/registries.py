import json
import base64
from uuid import UUID
from typing import cast
from fastapi import HTTPException
from sqlmodel import col
from src.utils import images
from sqlalchemy import select
from kr8s.asyncio import Api
from src.kubernetes import namespace
from src.models.types import Image
from src.models.metadata import LongLinkMetadata
from kr8s.asyncio.objects import Secret
from src.database.session import session_scope
from src.kubernetes.utils import apply
from src.database.services import registries
from src.database.models.registries import RegistryConnection

REGISTRY_LABEL = "longlink.io/registry-connection-id"


async def inspect(organization_id: UUID, image: Image) -> tuple[LongLinkMetadata, UUID | None]:
    """Inspect anonymously first, then try tenant-owned credentials outside a database session."""

    # Public images must not depend on saved credentials; retry only registry access denials.
    try:
        metadata = await images.required_metadata(image)
        return metadata, None

    # Retry only GHCR authorization failures with tenant-owned credentials.
    except HTTPException as exc:
        if exc.status_code != 403 or image.registry != RegistryConnection.host:
            raise

    # Release the credential-selection session before registry I/O.
    async with session_scope() as session:
        connections = await registries.credentials(session, organization_id)

    # Stop on a successful lookup or a non-authentication error, never masking invalid metadata.
    for connection in connections:
        try:
            metadata = await images.required_metadata(image, connection)
            return metadata, connection.id

        # Do not mask registry or metadata failures with another credential attempt.
        except HTTPException as exc:
            if exc.status_code != 403:
                raise

    # Report a stable access error after every eligible credential has been denied.
    raise HTTPException(status_code=403, detail="Registry denied image access. Check package permissions and registry credentials.")


async def synchronize(api: Api, organization_id: UUID) -> None:
    """Own the transaction that serializes registry credentials and shared pull secrets."""

    # Never let an older deployment overwrite a newly rotated registry credential.
    async with session_scope() as session:
        await registries.lock(session, organization_id)
        result = await session.scalars(select(RegistryConnection).where(col(RegistryConnection.organization_id) == organization_id))
        connections = result.all()
        compute_namespace = namespace.compute(organization_id)

        # Shared connection names let retained Knative revisions use rotated credentials.
        active = set()
        for connection in connections:
            secret_name = f"registry-{connection.id}"
            active.add(secret_name)
            authentication = base64.b64encode(f"{connection.username}:{connection.credential}".encode()).decode()
            secret = Secret(
                {
                    "metadata": {"name": secret_name, "namespace": compute_namespace, "labels": {REGISTRY_LABEL: str(connection.id)}},
                    "type": "kubernetes.io/dockerconfigjson",
                    "stringData": {".dockerconfigjson": json.dumps({"auths": {connection.host: {"auth": authentication}}})},
                },
                api=api,
            )
            await apply(secret)

        # Delete only secrets for explicitly removed, unused connections.
        async for candidate in Secret.list(api=api, namespace=compute_namespace, label_selector=REGISTRY_LABEL):
            secret = cast(Secret, candidate)
            if secret.name not in active:
                await secret.delete()
