import jwt
from uuid import UUID
from typing import Annotated
from fastapi import Cookie, Depends, Request, HTTPException
from src.utils import roles, token
from src.database import audit
from src.dependencies import RequestScope
from src.models.roles import OrganizationRoles
from src.utils.cookies import AUTH_COOKIE
from src.database.session import session_scope
from src.database.services import solutions, organizations
from sqlalchemy.ext.asyncio import AsyncSession
from src.database.models.users import User
from src.database.models.solutions import Solution
from src.database.models.association import UserOrganization


async def get_session(scope: RequestScope) -> AsyncSession:
    """Open the request's shared database session.

    Returns:
        A session closed at the end of the request without an implicit commit.

    """
    return await scope.enter_async_context(session_scope())


Session = Annotated[AsyncSession, Depends(get_session)]


async def browseruser(session: AsyncSession, credential: str | None, account: str | None = None) -> User:
    """Resolve a browser credential without owning its caller's audit scope.

    Returns:
        The active user whose password still matches the signed credential.

    Raises:
        HTTPException: With status 401 for missing, invalid, or stale browser credentials.

    """
    # Convert missing, expired, and invalidated sessions into one stable authentication error.
    if credential is None:
        raise HTTPException(status_code=401, detail="Not authenticated")

    # Reject malformed, expired, and wrongly scoped browser credentials before querying the Platform database.
    try:
        user_id, fingerprint = token.auth_token_claims(credential)
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Not authenticated") from None

    # Resolve only the active local identity; scoped dependencies load resource access on demand.
    user = await token.credential_user(session, user_id, fingerprint)
    if user is None or (account is not None and account != str(user.id)):
        raise HTTPException(status_code=401, detail="Not authenticated")
    return user


async def authuser(
    request: Request,
    session: Session,
    scope: RequestScope,
    credential: str | None = Cookie(default=None, alias=AUTH_COOKIE),
) -> User:
    """Authenticate a browser session and bind its user to the request audit scope.

    Returns:
        The authenticated user while their audit identity is bound to the request.

    """
    # Resolve the browser identity before entering the request's audit scope.
    user = await browseruser(session, credential, request.headers.get("X-LongLink-Account"))

    # Mark validated browser sessions so response middleware can prevent sensitive caching.
    request.state.user = user

    # Keep the current user available to database audit hooks for the whole route lifecycle.
    scope.enter_context(audit.actor(user.id))
    return user


CurrentUser = Annotated[User, Depends(authuser)]


def authadmin(user: CurrentUser) -> None:
    """Authenticate a platform administrator.

    Raises:
        HTTPException: With status 403 if the user is not a Platform administrator.

    """
    # Only administrator accounts can continue past this check.
    if not user.administrator:
        raise HTTPException(status_code=403, detail="Permission required")


async def authmember(organization_id: UUID, user: CurrentUser, session: Session) -> UserOrganization:
    """Authenticate an active Organization member.

    Returns:
        The user's active Organization membership.

    Raises:
        HTTPException: With status 403 if the user lacks active Organization access.

    """
    # Resolve Organization access once for the request's membership dependencies.
    membership = await organizations.membership(session, user.id, organization_id)
    if membership is None:
        raise HTTPException(status_code=403, detail="Access required")
    return membership


OrganizationMember = Annotated[UserOrganization, Depends(authmember)]


def authmaintainer(membership: OrganizationMember) -> UserOrganization:
    """Authenticate an Organization maintainer.

    Returns:
        The authorized Organization membership.

    Raises:
        HTTPException: With status 403 if the membership lacks maintenance privileges.

    """
    # Require maintenance privileges on the already authenticated membership.
    if not roles.atleast(membership.role, OrganizationRoles.maintain):
        raise HTTPException(status_code=403, detail="Permission required")
    return membership


OrganizationMaintainer = Annotated[UserOrganization, Depends(authmaintainer)]


def authorganizationadmin(membership: OrganizationMember) -> UserOrganization:
    """Authenticate an Organization administrator.

    Returns:
        The authorized Organization membership.

    Raises:
        HTTPException: With status 403 if the membership lacks administrator privileges.

    """
    # Require administrative privileges on the already authenticated membership.
    if not roles.atleast(membership.role, OrganizationRoles.admin):
        raise HTTPException(status_code=403, detail="Permission required")
    return membership


OrganizationAdmin = Annotated[UserOrganization, Depends(authorganizationadmin)]


def authowner(membership: OrganizationMember) -> UserOrganization:
    """Authenticate an Organization owner.

    Returns:
        The authorized Organization membership.

    Raises:
        HTTPException: With status 403 if the membership is not an owner.

    """
    # Require ownership on the already authenticated membership.
    if not roles.atleast(membership.role, OrganizationRoles.owner):
        raise HTTPException(status_code=403, detail="Permission required")
    return membership


OrganizationOwner = Annotated[UserOrganization, Depends(authowner)]


async def authsolutionmaintainer(solution_id: UUID, user: CurrentUser, session: Session) -> Solution:
    """Authenticate maintenance access to an active Solution without command locks.

    Returns:
        The Solution authorized for maintenance.

    """
    # Resolve maintenance access without loading Solution secrets.
    return await solutions.access(session, solution_id, user.id, mode="inspect")


SolutionMaintainer = Annotated[Solution, Depends(authsolutionmaintainer)]


async def authsolutionlogs(solution_id: UUID, user: CurrentUser, session: Session) -> tuple[UUID, dict[str, object]]:
    """Authenticate Solution log access and return its scoped cluster connection.

    Returns:
        The owning Organization UUID and its cluster kubeconfig.

    """
    # Resolve the authorized Solution's scoped cluster connection.
    return await organizations.solution_logs_access(session, user.id, solution_id)


SolutionLogAccess = Annotated[tuple[UUID, dict[str, object]], Depends(authsolutionlogs)]
