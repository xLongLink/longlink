from src import auth
from uuid import UUID
from fastapi import APIRouter, HTTPException
from src.operations import hibernation
from src.models.users import UserOrganizationMembership
from src.models.resources import OrganizationIdentity
from src.database.services import organizations
from src.models.organizations import OrganizationCreate
from src.database.models.association import UserOrganization
from src.database.models.organizations import Organization

router = APIRouter()


@router.get("/organizations/{organization_id}", response_model=UserOrganizationMembership)
async def get_organization(session: auth.Session, user: auth.CurrentUser, organization_id: UUID) -> UserOrganization:
    """Return the current user's membership for one Organization UUID.

    Returns:
        The authorized membership and its response-ready Organization.

    Raises:
        HTTPException: With status 404 if no active membership matches the Organization.

    """
    # Resolve the route UUID within the authenticated user's active memberships.
    membership = await organizations.membership(session, user.id, organization_id)
    if membership is None:
        raise HTTPException(status_code=404, detail="Organization not found")
    await session.commit()

    # Release membership locks before waking the authorized Organization.
    await hibernation.touch(organization_id)
    return membership


@router.post("/organizations", response_model=OrganizationIdentity, status_code=202)
async def create_organization(session: auth.Session, user: auth.CurrentUser, payload: OrganizationCreate) -> Organization:
    """Create Organization desired state and queue infrastructure creation.

    Returns:
        The newly persisted Organization awaiting infrastructure reconciliation.

    """
    # Persist the Organization with transactionally selected infrastructure registries.
    organization = await organizations.create(session, payload.name, user)
    await session.commit()
    return organization


@router.delete("/organizations/{organization_id}", status_code=202, response_model=OrganizationIdentity)
async def delete_organization(session: auth.Session, user: auth.CurrentUser, organization_id: UUID) -> Organization:
    """Mark one Organization absent and queue lifecycle cleanup.

    Returns:
        The tombstoned Organization awaiting lifecycle cleanup.

    """
    # Tombstone the Organization only after the service revalidates current ownership under its resource lock.
    result = await organizations.soft_delete(session, organization_id, user)
    await session.commit()
    return result
