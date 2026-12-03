from uuid import UUID
from fastapi import HTTPException
from pydantic import SecretStr
from sqlmodel import col
from src.utils import images
from sqlalchemy import select
from sqlalchemy.orm import defer, load_only
from collections.abc import Sequence
from src.models.roles import OrganizationRoles
from src.models.types import Image
from src.database.types import attr
from src.models.metadata import LongLinkMetadata
from src.database.session import session_scope
from src.database.services import operations, organizations
from src.models.operations import OperationKind
from sqlalchemy.ext.asyncio import AsyncSession
from src.database.models.solutions import Revision
from src.database.models.registries import RegistryConnection


async def lock(session: AsyncSession, organization_id: UUID) -> None:
    """Serialize registry mutations, secret synchronization, and revision admission."""

    # Lock and refresh Organization state before checking availability.
    organization = await organizations.lock_row(session, organization_id)
    if organization is None or organization.deleted_at is not None:
        raise HTTPException(status_code=409, detail="Organization is not available")


async def fetch(session: AsyncSession, organization_id: UUID) -> Sequence[RegistryConnection]:
    """List organization-owned connection identities without loading credentials."""

    # Load only connection metadata belonging to the authorized Organization.
    result = await session.scalars(
        select(RegistryConnection)
        .options(defer(attr(RegistryConnection.credential)))
        .where(col(RegistryConnection.organization_id) == organization_id)
        .order_by(col(RegistryConnection.username), col(RegistryConnection.id))
    )
    return result.all()


async def create(session: AsyncSession, organization_id: UUID, credential: SecretStr, user_id: UUID, username: str) -> RegistryConnection:
    """Authorize a registry connection and queue secret synchronization in the caller's final transaction."""

    # Revalidate access after the external lookup and serialize creation with secret synchronization.
    await lock(session, organization_id)
    await organizations.locked_membership(session, user_id, organization_id, OrganizationRoles.maintain)

    # Store new credentials within the authorized Organization.
    connection = RegistryConnection(organization_id=organization_id, username=username, credential=credential.get_secret_value())
    session.add(connection)

    # Always queue fresh work: active reconciliation may have synchronized older credentials.
    await operations.enqueue(session, kind=OperationKind.organization_create, target_id=organization_id)
    return connection


async def delete(session: AsyncSession, organization_id: UUID, connection_id: UUID, user_id: UUID) -> None:
    """Authorize removal of unused registry credentials and queue secret synchronization."""

    # Refresh maintenance access under the Organization lock after route authorization.
    await lock(session, organization_id)
    await organizations.locked_membership(session, user_id, organization_id, OrganizationRoles.maintain)

    # Resolve the tenant-owned identity without decrypting credentials.
    connection = await session.scalar(
        select(RegistryConnection)
        .options(load_only(attr(RegistryConnection.id), raiseload=True))
        .where(col(RegistryConnection.id) == connection_id, col(RegistryConnection.organization_id) == organization_id)
    )
    if connection is None:
        raise HTTPException(status_code=404, detail="Registry connection not found")

    # Retained deployment revisions must keep their registry credentials available.
    dependency = await session.scalar(select(col(Revision.id)).where(col(Revision.registry_connection_id) == connection_id).limit(1))
    if dependency is not None:
        raise HTTPException(status_code=409, detail="Registry connection is used by retained Solution revisions")
    await session.delete(connection)

    # Do not coalesce deletion with reconciliation that already applied its captured secrets.
    await operations.enqueue(session, kind=OperationKind.organization_create, target_id=organization_id)


async def resolve(session: AsyncSession, organization_id: UUID, connection_id: UUID | None, image: Image) -> RegistryConnection | None:
    """Resolve a retained connection within its organization and image host."""

    # Public images do not need a registry connection.
    if connection_id is None:
        return None

    # Never search other organizations or try unrelated credentials.
    connection = await session.get(RegistryConnection, connection_id, populate_existing=True)
    if connection is None or connection.organization_id != organization_id:
        raise HTTPException(status_code=404, detail="Registry connection not found")
    if connection.host != image.registry:
        raise HTTPException(status_code=422, detail="Registry connection does not match the image host")
    return connection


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

    # Only matching credentials in the caller-authorized organization may reach this registry.
    async with session_scope() as session:
        result = await session.scalars(
            select(RegistryConnection)
            .where(col(RegistryConnection.organization_id) == organization_id)
            .order_by(col(RegistryConnection.id))
        )
        connections = result.all()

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
