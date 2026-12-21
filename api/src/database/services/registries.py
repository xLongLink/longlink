from uuid import UUID
from fastapi import HTTPException
from pydantic import SecretStr
from sqlmodel import col
from sqlalchemy import select
from sqlalchemy.orm import defer, load_only
from collections.abc import Sequence
from src.models.roles import OrganizationRoles
from src.models.types import Image
from src.database.types import attr
from src.database.services import operations, organizations
from src.models.operations import OperationKind
from sqlalchemy.ext.asyncio import AsyncSession
from src.database.models.solutions import Revision
from src.database.models.registries import RegistryConnection


async def lock(session: AsyncSession, organization_id: UUID) -> None:
    """Serialize registry mutations, secret synchronization, and revision admission.

    Raises:
        HTTPException: With status 409 if the Organization cannot admit registry mutations.

    """
    # Lock and refresh Organization state before checking availability.
    organization = await organizations.lock_row(session, organization_id)
    if organization is None or organization.deleted_at is not None:
        raise HTTPException(status_code=409, detail="Organization is not available")


async def _lock_maintainer(session: AsyncSession, organization_id: UUID, user_id: UUID) -> None:
    """Revalidate maintenance access under the Organization lock."""
    await lock(session, organization_id)
    await organizations.locked_membership(session, user_id, organization_id, OrganizationRoles.maintain)


async def fetch(session: AsyncSession, organization_id: UUID) -> Sequence[RegistryConnection]:
    """List organization-owned connection identities without loading credentials.

    Returns:
        The Organization's registry connection identities.

    """
    # Load only connection metadata belonging to the authorized Organization.
    result = await session.scalars(
        select(RegistryConnection)
        .options(defer(attr(RegistryConnection.credential)))
        .where(col(RegistryConnection.organization_id) == organization_id)
        .order_by(col(RegistryConnection.username), col(RegistryConnection.id)),
    )
    return result.all()


async def create(session: AsyncSession, organization_id: UUID, credential: SecretStr, user_id: UUID, username: str) -> RegistryConnection:
    """Authorize a registry connection and queue secret synchronization in the caller's final transaction.

    Returns:
        The newly persisted registry connection.

    """
    # Revalidate access after the external lookup and serialize creation with secret synchronization.
    await _lock_maintainer(session, organization_id, user_id)

    # Store new credentials within the authorized Organization.
    connection = RegistryConnection(organization_id=organization_id, username=username, credential=credential.get_secret_value())
    session.add(connection)

    # Always queue fresh work: active reconciliation may have synchronized older credentials.
    await operations.enqueue(session, kind=OperationKind.organization_create, target_id=organization_id)
    return connection


async def delete(session: AsyncSession, organization_id: UUID, connection_id: UUID, user_id: UUID) -> None:
    """Authorize removal of unused registry credentials and queue secret synchronization.

    Raises:
        HTTPException: With status 404 for a missing connection or 409 if retained revisions still reference it.

    """
    # Refresh maintenance access under the Organization lock after route authorization.
    await _lock_maintainer(session, organization_id, user_id)

    # Resolve the tenant-owned identity without decrypting credentials.
    connection = await session.scalar(
        select(RegistryConnection)
        .options(load_only(attr(RegistryConnection.id), raiseload=True))
        .where(col(RegistryConnection.id) == connection_id, col(RegistryConnection.organization_id) == organization_id),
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
    """Resolve a retained connection within its organization and image host.

    Returns:
        The matching connection, or None when no connection UUID was supplied.

    Raises:
        HTTPException: With status 404 for a missing tenant-owned connection or 422 for an image-host mismatch.

    """
    # Public images do not need a registry connection.
    if connection_id is None:
        return None

    # Never search other organizations or try unrelated credentials.
    connection = await session.scalar(
        select(RegistryConnection)
        .where(col(RegistryConnection.id) == connection_id, col(RegistryConnection.organization_id) == organization_id)
        .execution_options(populate_existing=True),
    )
    if connection is None:
        raise HTTPException(status_code=404, detail="Registry connection not found")
    if connection.host != image.registry:
        raise HTTPException(status_code=422, detail="Registry connection does not match the image host")
    return connection


async def credentials(session: AsyncSession, organization_id: UUID) -> Sequence[RegistryConnection]:
    """Load tenant-owned credentials in deterministic inspection order.

    Returns:
        The Organization's registry credentials in inspection order.

    """
    # Only credentials in the caller-authorized organization may reach the registry.
    result = await session.scalars(
        select(RegistryConnection).where(col(RegistryConnection.organization_id) == organization_id).order_by(col(RegistryConnection.id)),
    )
    return result.all()
