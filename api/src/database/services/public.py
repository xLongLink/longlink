from uuid import UUID
from fastapi import HTTPException
from sqlmodel import col
from sqlalchemy import Select, func, select
from sqlalchemy.orm import load_only, selectinload, contains_eager
from collections.abc import Sequence
from src.database.types import attr
from src.models.pagination import Pagination
from sqlalchemy.ext.asyncio import AsyncSession
from src.database.models.computes import ComputeRegistry
from src.database.models.solutions import Revision, Solution
from src.database.models.permissions import PermissionCatalog
from src.database.models.organizations import Organization


def _publication_query() -> Select[Solution]:
    """Select public, active Solutions belonging to active Organizations.

    Returns:
        The query restricted to published Solutions and their active Organizations.

    """
    return (
        select(Solution)
        .join(Organization, col(Organization.id) == col(Solution.organization_id))
        .where(col(Solution.public).is_(True), col(Solution.deleted_at).is_(None), col(Organization.deleted_at).is_(None))
    )


def _metadata_query() -> Select[Solution]:
    """Select published display metadata without management or infrastructure fields.

    Returns:
        The publication query with only public display relationships and fields loaded.

    """
    # Keep infrastructure, release configuration, and secrets outside public metadata reads.
    return _publication_query().options(
        load_only(
            attr(Solution.id),
            attr(Solution.name),
            attr(Solution.description),
            attr(Solution.status),
            attr(Solution.public),
            attr(Solution.deployed_revision_id),
            raiseload=True,
        ),
        contains_eager(attr(Solution.organization)).load_only(attr(Organization.id), attr(Organization.name), raiseload=True),
        selectinload(attr(Solution.deployed_revision)).load_only(attr(Revision.banner), attr(Revision.version), raiseload=True),
    )


async def fetch(session: AsyncSession, pagination: Pagination) -> tuple[Sequence[Solution], int]:
    """Read one page of explicitly published Solutions in active Organizations.

    Returns:
        The requested published Solutions and total matching count.

    """
    # Apply pagination only after the shared publication and metadata restrictions.
    statement = (
        _metadata_query()
        .order_by(col(Solution.created_at).desc(), col(Solution.id).desc())
        .offset(pagination.offset)
        .limit(pagination.page_size)
    )
    result = await session.scalars(statement)
    count_result = await session.execute(_publication_query().with_only_columns(func.count(), maintain_column_froms=True))
    return result.all(), count_result.scalar_one()


async def detail(session: AsyncSession, solution_id: UUID) -> Solution:
    """Read one published Solution's display metadata.

    Returns:
        The published Solution with public display fields loaded.

    Raises:
        HTTPException: With status 404 if the Solution is not actively published.

    """
    # Private, deleted, and unknown Solutions share the same response.
    statement = _metadata_query().where(col(Solution.id) == solution_id)
    result = await session.scalars(statement)
    solution = result.one_or_none()
    if solution is None:
        raise HTTPException(status_code=404, detail="Solution not found")
    return solution


async def is_published(session: AsyncSession, organization_id: UUID, solution_id: UUID) -> bool:
    """Check publication and ownership before serving a public browser route.

    Returns:
        Whether the active Solution is published under the requested Organization.

    """
    # Select only the identifier; browser admission needs no runtime or display metadata.
    statement = (
        _publication_query()
        .with_only_columns(col(Solution.id))
        .where(col(Solution.id) == solution_id, col(Solution.organization_id) == organization_id)
    )
    result = await session.scalar(statement)
    return result is not None


async def runtime(session: AsyncSession, solution_id: UUID) -> tuple[Solution, ComputeRegistry, dict[str, object] | None]:
    """Resolve a published runtime without borrowing any member's authority.

    Returns:
        The published Solution, compute registry, and deployed catalog.

    Raises:
        HTTPException: With status 404 if no published runtime matches.

    """
    # Recheck publication on every request, including requests from logged-in viewers.
    statement = (
        _publication_query()
        .with_only_columns(Solution, ComputeRegistry, col(PermissionCatalog.catalog))
        .outerjoin(PermissionCatalog, col(PermissionCatalog.revision_id) == col(Solution.deployed_revision_id))
        .join(ComputeRegistry, col(ComputeRegistry.id) == col(Organization.compute_id))
        .options(
            load_only(
                attr(Solution.id),
                attr(Solution.organization_id),
                attr(Solution.secrets),
                attr(Solution.status),
            ),
            load_only(attr(ComputeRegistry.id), attr(ComputeRegistry.gateway_url), attr(ComputeRegistry.gateway_certificate)),
        )
        .where(col(Solution.id) == solution_id)
        .execution_options(populate_existing=True)
    )
    result = await session.execute(statement)
    access = result.one_or_none()
    if access is None:
        raise HTTPException(status_code=404, detail="Solution not found")
    return access
