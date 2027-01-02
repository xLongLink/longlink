from src import auth
from uuid import UUID
from fastapi import APIRouter
from collections.abc import Sequence
from src.models.users import UserUpdate, CurrentUser, UserOrganizationInvitation, UserOrganizationMembership
from src.database.services import invitations, organizations
from src.database.models.users import User
from src.database.models.association import UserOrganization
from src.database.models.invitations import OrganizationInvitation

router = APIRouter()


@router.get("/me", response_model=CurrentUser)
async def get_me(user: auth.CurrentUser) -> User:
    """Return the authenticated user's details.

    Returns:
        The authenticated active user.

    """
    return user


@router.get("/me/organizations", response_model=list[UserOrganizationMembership])
async def get_my_organizations(session: auth.Session, user: auth.CurrentUser) -> Sequence[UserOrganization]:
    """Return the authenticated user's organization memberships.

    Returns:
        The user's memberships in active Organizations.

    """
    # Return active membership response data through the Organization persistence service.
    return await organizations.memberships(session, user.id)


@router.get("/me/invitations", response_model=list[UserOrganizationInvitation])
async def get_my_invitations(session: auth.Session, user: auth.CurrentUser) -> Sequence[OrganizationInvitation]:
    """Return the authenticated user's pending Organization invitations.

    Returns:
        Unexpired invitations addressed to the user's email for active Organizations.

    """
    # Match unexpired invitations to the account's email address.
    return await invitations.pending(session, user)


@router.post("/me/invitations/{invitation_id}/accept", status_code=204)
async def accept_my_invitation(session: auth.Session, invitation_id: UUID, user: auth.CurrentUser) -> None:
    """Join an Organization by accepting one pending invitation."""
    # Commit the new membership together with the consumed invitation.
    await invitations.accept(session, user, invitation_id)
    await session.commit()


@router.delete("/me/invitations/{invitation_id}", status_code=204)
async def decline_my_invitation(session: auth.Session, invitation_id: UUID, user: auth.CurrentUser) -> None:
    """Decline one pending Organization invitation."""
    # Delete the invitation so it also disappears from the Organization's invitation list.
    await invitations.decline(session, user, invitation_id)
    await session.commit()


@router.patch("/me", response_model=CurrentUser)
async def patch_me(session: auth.Session, payload: UserUpdate, user: auth.CurrentUser) -> User:
    """Update the authenticated user's details.

    Returns:
        The user with updated profile details.

    """
    # Persist the authoritative profile; Solutions refresh it on the user's next request.
    if payload.preferences is not None:
        await session.refresh(user, attribute_names=["preferences"], with_for_update=True)
        changes = payload.preferences.model_dump(by_alias=True, exclude_unset=True)
        user.preferences = {key: value for key, value in (user.preferences | changes).items() if value is not None}
    user.sqlmodel_update(payload.model_dump(exclude_none=True, exclude={"preferences"}))
    await session.commit()

    return user
