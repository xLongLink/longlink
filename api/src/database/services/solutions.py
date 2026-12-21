from uuid import UUID
from typing import TYPE_CHECKING, Literal, cast
from fastapi import HTTPException
from datetime import UTC, datetime
from sqlmodel import col
from src.utils import roles, images
from sqlalchemy import or_, func, select, update
from sqlalchemy.orm import defer, selectinload, contains_eager
from collections.abc import Mapping, Sequence
from src.models.roles import OrganizationRoles
from src.database.types import attr
from src.models.metadata import InspectedImage
from src.models.solutions import SolutionCreate, validate_environment_variables
from src.database.services import operations, registries, organizations
from src.models.operations import OperationKind
from src.models.pagination import Pagination
from sqlalchemy.ext.asyncio import AsyncSession
from src.models.organizations import solution_limit
from src.database.models.solutions import Revision, Solution
from src.database.models.operations import Operation
from src.database.models.association import UserOrganization
from src.database.models.permissions import PermissionCatalog, SolutionMemberAccess
from src.database.models.organizations import Organization

if TYPE_CHECKING:
    from sqlalchemy.engine import CursorResult


async def update_active(session: AsyncSession, solution_id: UUID, **values: object) -> bool:
    """Apply a deployment change only while the Solution is active.

    Returns:
        Whether the Solution still existed and had not been marked for deletion.

    """
    statement = update(Solution).where(col(Solution.id) == solution_id, col(Solution.deleted_at).is_(None)).values(**values)
    result = cast("CursorResult[tuple[object, ...]]", await session.execute(statement))
    return result.rowcount == 1


async def fetch(session: AsyncSession, pagination: Pagination, search: str = "") -> tuple[Sequence[Solution], int]:
    """Return one newest-first page of active solutions for administrator views.

    Returns:
        The requested Solutions and total matching count.

    """
    # Match literal Solution details and owning Organization names before pagination.
    query = (
        select(Solution).join(Organization, col(Organization.id) == col(Solution.organization_id)).where(col(Solution.deleted_at).is_(None))
    )
    if search:
        query = query.where(
            or_(
                col(Solution.name).icontains(search, autoescape=True),
                col(Solution.description).icontains(search, autoescape=True),
                # Administrators can also locate Solutions by their owning Organization.
                col(Organization.name).icontains(search, autoescape=True),
            ),
        )

    # Load response image and deployment state without decrypting secrets or revision environments.
    statement = (
        query.options(
            contains_eager(attr(Solution.organization)).load_only(
                attr(Organization.id),
                attr(Organization.name),
                attr(Organization.status),
            ),
            defer(attr(Solution.secrets)),
            selectinload(attr(Solution.desired_revision)).load_only(attr(Revision.image), attr(Revision.failed), raiseload=True),
            selectinload(attr(Solution.deployed_revision)).load_only(attr(Revision.banner), attr(Revision.version), raiseload=True),
            selectinload(attr(Solution.tag_assignments)),
        )
        # Use the identity as a tie-breaker for stable pagination.
        .order_by(col(Solution.created_at).desc(), col(Solution.id).desc())
        .offset(pagination.offset)
        .limit(pagination.page_size)
    )
    result = await session.scalars(statement)

    # Count matches before pagination using the same visibility and search filters.
    count_result = await session.execute(query.with_only_columns(func.count(), maintain_column_froms=True))
    return result.all(), count_result.scalar_one()


async def create(
    session: AsyncSession,
    organization_id: UUID,
    payload: SolutionCreate,
    inspected: InspectedImage,
    *,
    user_id: UUID,
) -> Solution:
    """Create an Organization-owned LongLink Solution.

    Returns:
        The newly persisted Solution.

    Raises:
        HTTPException: With status 404 for a missing Organization or 409 for unavailable state or exhausted Solution capacity.

    """
    # Serialize creation against Organization deletion and capacity checks.
    organization = await organizations.lock_row(session, organization_id)
    if organization is None:
        raise HTTPException(status_code=404, detail="Organization not found")
    if organization.deleted_at is not None:
        raise HTTPException(status_code=409, detail="Organization is not available")

    # Revalidate the caller after locking the Organization so revoked access cannot use stale request state.
    await organizations.locked_membership(session, user_id, organization_id, OrganizationRoles.maintain)

    # Serialize solution creation through the locked Organization to enforce its limit.
    max_solutions = solution_limit(has_payment_method=organization.stripe_payment_method_id is not None)
    limit_solution_id = await session.scalar(
        select(col(Solution.id))
        .where(col(Solution.organization_id) == organization_id, col(Solution.deleted_at).is_(None))
        .offset(max_solutions - 1)
        .limit(1),
    )

    # Reject creation before allocating a Solution or release snapshot.
    if limit_solution_id is not None:
        raise HTTPException(status_code=409, detail=f"Organization Solution limit reached ({max_solutions}).")

    # Persist the Solution with its UUID identity independently of its display name.
    solution = Solution(organization_id=organization_id, name=payload.name, description=payload.description, secrets={})
    session.add(solution)
    await session.flush()

    # Default Organization administrators and owners to write access for the new Solution.
    administrator_ids = await session.scalars(
        select(col(UserOrganization.user_id)).where(
            col(UserOrganization.organization_id) == organization_id,
            col(UserOrganization.role).in_((OrganizationRoles.admin, OrganizationRoles.owner)),
        ),
    )
    for administrator_id in administrator_ids:
        access = SolutionMemberAccess(
            role="write",
            user_id=administrator_id,
            solution_id=solution.id,
            organization_id=organization_id,
            created_id=user_id,
        )
        session.add(access)

    # Creation uses the same immutable release boundary as subsequent updates.
    await deploy(session, solution, user_id, inspected, payload.envs)

    return solution


async def access(
    session: AsyncSession,
    solution_id: UUID,
    user_id: UUID,
    *,
    mode: Literal["inspect", "mutate", "delete"] = "mutate",
) -> Solution:
    """Revalidate maintenance access, including tombstones only for deletion retries.

    Returns:
        The Solution authorized for maintenance.

    Raises:
        HTTPException: With status 403 for missing access or insufficient maintenance privileges.

    """
    # SQLite needs a write reservation because SELECT FOR UPDATE is a no-op there.
    if mode != "inspect" and session.get_bind().dialect.name == "sqlite":
        await session.execute(update(Solution).where(col(Solution.id) == solution_id).values(updated_at=col(Solution.updated_at)))

    # Serialize commands and permission changes before recording a deployment.
    statement = (
        select(Solution, col(UserOrganization.role))
        .options(defer(attr(Solution.secrets)))
        .join(UserOrganization, col(UserOrganization.organization_id) == col(Solution.organization_id))
        .join(Organization, col(Organization.id) == col(Solution.organization_id))
        .where(
            col(Solution.id) == solution_id,
            col(Organization.deleted_at).is_(None),
            # Authorization is scoped to the requesting Organization member.
            col(UserOrganization.user_id) == user_id,
        )
        # Refresh any identity-map state before a command takes its lock.
        .execution_options(populate_existing=True)
    )
    if mode != "delete":
        statement = statement.where(col(Solution.deleted_at).is_(None))
    if mode != "inspect":
        statement = statement.with_for_update(of=(Solution, UserOrganization))
    result = await session.execute(statement)
    row = result.one_or_none()
    if row is None:
        raise HTTPException(status_code=403, detail="Access required")

    # Read access does not imply permission to change releases.
    solution, role = row
    if not roles.atleast(role, OrganizationRoles.maintain):
        raise HTTPException(status_code=403, detail="Permission required")
    return solution


async def deploy(
    session: AsyncSession,
    solution: Solution,
    user_id: UUID,
    inspected: InspectedImage,
    envs: Mapping[str, str],
) -> None:
    """Append a snapshot and queue its exact deployment target.

    Raises:
        HTTPException: With status 422 for missing build-time permissions, required environment values, or invalid release data.

    """
    # Require build-time defaults before accepting an image for deployment.
    metadata, registry_connection_id = inspected
    if metadata.permissions is None:
        raise HTTPException(status_code=422, detail="Rebuild the Solution with build-time permission metadata before deploying")

    # Validate the registry connection under the caller's Organization lock.
    await registries.resolve(session, solution.organization_id, registry_connection_id, metadata.image)

    # Validate the complete environment, including unchanged variables.
    environment = dict(envs)
    try:
        validate_environment_variables(environment)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    missing = images.missing_envs(metadata, environment)

    # Required image variables must exist in the complete environment.
    if missing:
        raise HTTPException(status_code=422, detail=f"Solution environment does not satisfy required image variables: {', '.join(missing)}")

    # Never change Solution-owned runtime credentials when appending a release.
    revision = Revision(
        solution_id=solution.id,
        image=metadata.image.value,
        version=metadata.version,
        banner=metadata.banner,
        envs=environment,
        created_id=user_id,
        registry_connection_id=registry_connection_id,
    )
    session.add(revision)
    await session.flush()

    # Retain image-defined defaults with the immutable revision, independently of workload readiness.
    catalog = PermissionCatalog(revision_id=revision.id, catalog=metadata.permissions.model_dump(mode="json"), created_id=user_id)
    session.add(catalog)

    # Publish and enqueue the immutable snapshot in the caller's transaction.
    solution.desired_revision_id = revision.id
    operation = Operation(kind=OperationKind.solution_deploy, target_id=revision.id)
    session.add(operation)


async def delete(session: AsyncSession, solution_id: UUID, user_id: UUID) -> None:
    """Authorize, tombstone, and queue cleanup for one LongLink Solution."""
    # Revalidate current maintenance access while allowing unfinished deletion to resume.
    solution = await access(session, solution_id, user_id, mode="delete")

    # Record the tombstone and schedule external cleanup in one transaction.
    if solution.deleted_at is None:
        now = datetime.now(UTC)
        solution.deleted_at = now
        solution.deleted_id = user_id

    await operations.enqueue(session, kind=OperationKind.solution_delete, target_id=solution.id)
