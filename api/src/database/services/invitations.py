from uuid import UUID
from fastapi import HTTPException
from datetime import UTC, datetime, timedelta
from sqlmodel import col
from src.utils import roles
from sqlalchemy import Select, select
from sqlalchemy.orm import contains_eager
from collections.abc import Sequence
from src.models.roles import OrganizationRoles
from src.database.types import attr
from src.database.services import organizations
from sqlalchemy.ext.asyncio import AsyncSession
from src.models.organizations import OrganizationInvitationCreate
from src.database.models.users import User
from src.database.models.association import UserOrganization
from src.database.models.invitations import OrganizationInvitation
from src.database.models.organizations import Organization

INVITATION_LIFETIME = timedelta(days=7)


def _active_query() -> Select[OrganizationInvitation]:
    """Select unexpired grants for active Organizations, newest first.

    Returns:
        The query restricted to unexpired invitations and active Organizations.

    """
    return (
        select(OrganizationInvitation)
        .join(Organization, col(Organization.id) == col(OrganizationInvitation.organization_id))
        .where(col(OrganizationInvitation.created_at) > datetime.now(UTC) - INVITATION_LIFETIME, col(Organization.deleted_at).is_(None))
        .order_by(col(OrganizationInvitation.created_at).desc())
    )


async def fetch(session: AsyncSession, organization_id: UUID) -> Sequence[OrganizationInvitation]:
    """Return active email grants for one Organization.

    Returns:
        The Organization's unexpired invitations, newest first.

    """
    # Scope the shared active grant query to the requested Organization.
    statement = _active_query().where(col(OrganizationInvitation.organization_id) == organization_id)
    result = await session.scalars(statement)
    return result.all()


async def pending(session: AsyncSession, user: User) -> Sequence[OrganizationInvitation]:
    """Return unexpired invitations addressed to the user's email.

    Returns:
        The user's pending invitations for active Organizations.

    """
    # Load response-ready Organizations and hide grants for deleted Organizations.
    statement = (
        _active_query()
        .options(
            contains_eager(attr(OrganizationInvitation.organization)).load_only(
                attr(Organization.id),
                attr(Organization.name),
                attr(Organization.status),
            ),
        )
        .where(col(OrganizationInvitation.email) == user.email)
    )
    result = await session.scalars(statement)
    return result.all()


async def accept(session: AsyncSession, user: User, invitation_id: UUID) -> None:
    """Admit the user to an Organization through one unexpired invitation.

    Raises:
        HTTPException: With status 404 if no active invitation matches the user and Organization.

    """
    # Resolve the recipient's grant without taking its lock before the Organization admission lock.
    result = await session.execute(
        select(col(OrganizationInvitation.email), col(OrganizationInvitation.organization_id)).where(
            col(OrganizationInvitation.id) == invitation_id,
        ),
    )
    pending_invitation = result.one_or_none()
    if pending_invitation is None or pending_invitation.email != user.email:
        raise HTTPException(status_code=404, detail="Invitation not found")

    # Lock the Organization, then refresh the grant so concurrent revocations cannot be accepted.
    organization = await organizations.lock(session, pending_invitation.organization_id)
    invitation = await session.get(OrganizationInvitation, invitation_id, populate_existing=True, with_for_update=True)
    if invitation is None or organization.deleted_at is not None or invitation.created_at <= datetime.now(UTC) - INVITATION_LIFETIME:
        raise HTTPException(status_code=404, detail="Invitation not found")

    # Keep an existing member's role when consuming another invitation.
    member_id = await session.scalar(
        select(col(UserOrganization.user_id)).where(
            col(UserOrganization.user_id) == user.id,
            col(UserOrganization.organization_id) == organization.id,
        ),
    )
    if member_id is None:
        membership = UserOrganization(user_id=user.id, organization_id=organization.id, role=invitation.role)
        session.add(membership)

    # Consume the grant together with the admission.
    await session.delete(invitation)


def _require_invitation_role(caller: OrganizationRoles, role: OrganizationRoles) -> None:
    """Restrict invitation management to the caller's role or below.

    Raises:
        HTTPException: With status 403 if the invitation exceeds the caller's authority.

    """
    if not roles.atleast(caller, role):
        raise HTTPException(status_code=403, detail="Invitation role permissions required")


async def create(session: AsyncSession, organization_id: UUID, payload: OrganizationInvitationCreate, user_id: UUID) -> None:
    """Authorize and create one Organization invitation.

    Raises:
        HTTPException: With status 403 for insufficient role authority or 409 for an existing member.

    """
    # Lock the Organization before revalidating the caller's active invitation permission.
    _, membership = await organizations.lock_active_access(session, user_id, organization_id, OrganizationRoles.maintain)
    _require_invitation_role(membership.role, payload.role)

    # Reject emails that already belong to the locked Organization.
    if (
        await session.scalar(
            select(col(User.id))
            .join(UserOrganization, col(UserOrganization.user_id) == col(User.id))
            .where(col(UserOrganization.organization_id) == organization_id, col(User.email) == payload.email),
        )
        is not None
    ):
        raise HTTPException(status_code=409, detail="User is already a member")

    # Re-inviting replaces the existing active grant and refreshes its delivery timestamp.
    invitation_statement = (
        select(OrganizationInvitation)
        .where(col(OrganizationInvitation.organization_id) == organization_id, col(OrganizationInvitation.email) == payload.email)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    invitation = await session.scalar(invitation_statement)

    # Create the grant while the Organization lock serializes invitation commands.
    if invitation is None:
        invitation = OrganizationInvitation(organization_id=organization_id, email=payload.email, role=payload.role)
        session.add(invitation)
        return

    # Replacing a grant requires the same authority as revoking its existing role.
    _require_invitation_role(membership.role, invitation.role)

    invitation.role = payload.role
    invitation.created_at = datetime.now(UTC)


async def revoke(session: AsyncSession, organization_id: UUID, invitation_id: UUID, user_id: UUID) -> None:
    """Authorize and revoke one active Organization invitation.

    Raises:
        HTTPException: With status 404 for a missing invitation or 403 for insufficient role authority.

    """
    # Lock the Organization before revalidating the caller's active invitation permission.
    _, membership = await organizations.lock_active_access(session, user_id, organization_id, OrganizationRoles.maintain)

    # Resolve only an invitation belonging to the locked Organization.
    invitation = await session.get(OrganizationInvitation, invitation_id, with_for_update=True)
    if invitation is None or invitation.organization_id != organization_id:
        raise HTTPException(status_code=404, detail="Invitation not found")
    _require_invitation_role(membership.role, invitation.role)

    await session.delete(invitation)


async def decline(session: AsyncSession, user: User, invitation_id: UUID) -> None:
    """Delete one invitation addressed to the user's email.

    Raises:
        HTTPException: With status 404 if the user has no matching active invitation.

    """
    # Hide grants addressed to other accounts behind the same response as missing grants.
    invitation = await session.get(OrganizationInvitation, invitation_id, with_for_update=True)
    if invitation is None or invitation.email != user.email:
        raise HTTPException(status_code=404, detail="Invitation not found")

    await session.delete(invitation)
