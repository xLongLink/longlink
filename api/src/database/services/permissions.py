from uuid import UUID
from fastapi import HTTPException
from longlink import permissions
from sqlmodel import col
from sqlalchemy import select
from src.models import permissions as models
from sqlalchemy.orm import defer
from src.models.roles import OrganizationRoles
from src.database.types import attr
from src.database.services import organizations
from sqlalchemy.ext.asyncio import AsyncSession
from src.database.models.solutions import Solution
from src.database.models.association import UserOrganization
from src.database.models.permissions import PermissionCatalog, SolutionMemberAccess
from src.database.models.organizations import Organization


async def load_solution(session: AsyncSession, solution_id: UUID, user_id: UUID) -> Solution:
    """Load and lock an active Solution after checking management authority.

    Returns:
        The locked Solution authorized for management.

    Raises:
        HTTPException: With status 404 for a missing Solution or 403 for an unavailable Organization.

    """
    # Serialize administrative edits with membership revocation and Solution commands.
    organization_id = await session.scalar(
        select(col(Solution.organization_id)).where(col(Solution.id) == solution_id, col(Solution.deleted_at).is_(None)),
    )
    if organization_id is None:
        raise HTTPException(status_code=404, detail="Solution not found")
    organization = await organizations.lock(session, organization_id)
    if organization.deleted_at is not None:
        raise HTTPException(status_code=403, detail="Organization unavailable")
    await organizations.locked_membership(session, user_id, organization_id, OrganizationRoles.admin)

    # Load authoritative Solution state without runtime credentials, locking administrative reads.
    statement = (
        select(Solution)
        .options(defer(attr(Solution.secrets)))
        .where(col(Solution.id) == solution_id, col(Solution.deleted_at).is_(None))
        .execution_options(populate_existing=True)
        .with_for_update()
    )
    solution = await session.scalar(statement)
    if solution is None:
        raise HTTPException(status_code=404, detail="Solution not found")
    return solution


def _parse_catalog(catalog: dict[str, object]) -> permissions.Catalog:
    """Reject legacy manifests before validating deployed endpoint permissions.

    Returns:
        The validated deployed permission catalog.

    Raises:
        HTTPException: With status 409 if the manifest requires a rebuild before permissions can be used.

    """
    # Check legacy fields before validation, which can hide extras behind the endpoint limit.
    endpoints = catalog.get("endpoints")
    if isinstance(endpoints, list) and any(
        isinstance(endpoint, dict) and ("key" in endpoint or "summary" in endpoint) for endpoint in endpoints
    ):
        raise HTTPException(status_code=409, detail="Rebuild and deploy the Solution to load endpoint permissions")
    return permissions.Catalog.model_validate(catalog)


async def catalog(session: AsyncSession, solution: Solution) -> permissions.Catalog | None:
    """Select defaults only from the successfully deployed revision.

    Returns:
        The deployed permission catalog, or None if no catalog record exists.

    """
    record = await session.get(PermissionCatalog, solution.deployed_revision_id) if solution.deployed_revision_id else None
    return _parse_catalog(record.catalog) if record is not None else None


async def member(session: AsyncSession, solution: Solution, user_id: UUID) -> dict[str, object]:
    """Return the saved role and the deployed revision used to review it.

    Returns:
        The member's saved role and reviewed revision UUID.

    Raises:
        HTTPException: With status 403 for missing member access or 409 for unavailable deployed permissions.

    """
    # Require active tenant membership while reading deployed permissions without identity-map state.
    result = await session.execute(
        select(col(PermissionCatalog.revision_id), col(PermissionCatalog.catalog), col(SolutionMemberAccess.role))
        .select_from(UserOrganization)
        .join(Organization, col(Organization.id) == col(UserOrganization.organization_id))
        .outerjoin(PermissionCatalog, col(PermissionCatalog.revision_id) == solution.deployed_revision_id)
        .outerjoin(
            SolutionMemberAccess,
            (col(SolutionMemberAccess.user_id) == user_id) & (col(SolutionMemberAccess.solution_id) == solution.id),
        )
        .where(
            col(UserOrganization.user_id) == user_id,
            col(UserOrganization.organization_id) == solution.organization_id,
            col(Organization.deleted_at).is_(None),
        ),
    )
    access = result.one_or_none()
    if access is None:
        raise HTTPException(status_code=403, detail="Access required")
    if access.revision_id is None:
        raise HTTPException(status_code=409, detail="Rebuild and deploy the Solution to load endpoint permissions")
    _parse_catalog(access.catalog)
    return {"role": access.role, "revision_id": access.revision_id}


async def update_member(session: AsyncSession, solution: Solution, member_id: UUID, payload: models.AccessUpdate) -> None:
    """Save a reviewed assignment atomically under the Solution management lock.

    Raises:
        HTTPException: With status 403 for missing member access, 409 for a changed catalog, or 422 for an unknown role.

    """
    # The caller holds the active Organization lock; only target membership remains to check.
    membership = await session.scalar(
        select(col(UserOrganization.user_id)).where(
            col(UserOrganization.user_id) == member_id,
            col(UserOrganization.organization_id) == solution.organization_id,
        ),
    )
    if membership is None:
        raise HTTPException(status_code=403, detail="Access required")

    # Reject stale catalog reviews before changing assignments.
    definition = await catalog(session, solution)
    if definition is None or payload.revision_id != solution.deployed_revision_id:
        raise HTTPException(status_code=409, detail="Permission catalog changed; reload before saving")
    if payload.role is not None and payload.role not in definition.roles:
        raise HTTPException(status_code=422, detail="Unknown Solution role")

    # The parent lock serializes both existing assignments and first-time inserts.
    access = await session.get(SolutionMemberAccess, (member_id, solution.id), populate_existing=True)
    if access is None:
        access = SolutionMemberAccess(
            role=payload.role,
            user_id=member_id,
            solution_id=solution.id,
            organization_id=solution.organization_id,
        )
        session.add(access)
    else:
        access.role = payload.role


async def runtime_role(session: AsyncSession, solution: Solution, user_id: UUID) -> tuple[permissions.Catalog, str]:
    """Resolve the deployed catalog and assigned role for browser and MCP requests.

    Returns:
        The validated deployed catalog and the user's assigned runtime role.

    """
    # Read only the deployed catalog and the exact caller's assignment.
    result = await session.execute(
        select(col(PermissionCatalog.catalog), col(SolutionMemberAccess.role))
        .select_from(PermissionCatalog)
        .outerjoin(
            SolutionMemberAccess,
            (col(SolutionMemberAccess.user_id) == user_id) & (col(SolutionMemberAccess.solution_id) == solution.id),
        )
        .where(col(PermissionCatalog.revision_id) == solution.deployed_revision_id),
    )
    access = result.one_or_none()
    return validate_runtime_role(access.catalog if access is not None else None, access.role if access is not None else None)


def validate_runtime_role(catalog: dict[str, object] | None, role: str | None) -> tuple[permissions.Catalog, str]:
    """Validate deployed permissions shared by browser and MCP admission.

    Returns:
        The deployed catalog and a role defined by that catalog.

    Raises:
        HTTPException: With status 403 if the catalog or assigned role does not grant valid Solution access.

    """
    # Missing deployed catalogs cannot authorize runtime access.
    if catalog is None:
        raise HTTPException(status_code=403, detail="Solution access required")

    # Reject invalid deployed catalogs before checking the assignment.
    definition = _parse_catalog(catalog)
    if role is None:
        raise HTTPException(status_code=403, detail="Solution access required")

    return definition, role
