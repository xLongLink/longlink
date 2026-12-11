from uuid import UUID
from typing import TYPE_CHECKING, cast
from datetime import UTC, datetime, timedelta
from sqlmodel import col
from sqlalchemy import Update, or_, case, func, select, update
from sqlalchemy.orm import defer, load_only, selectinload
from collections.abc import Sequence
from src.database.types import attr
from src.models.statuses import Status
from src.models.operations import OperationKind
from src.models.pagination import Pagination
from sqlalchemy.ext.asyncio import AsyncSession
from src.database.models.solutions import Revision, Solution
from src.database.models.operations import Operation
from src.database.models.organizations import Organization

if TYPE_CHECKING:
    from sqlalchemy.engine import CursorResult


async def fetch(session: AsyncSession, pagination: Pagination, search: str = "") -> tuple[Sequence[dict[str, object]], int]:
    """Return one newest-first page of platform operations.

    Returns:
        The operation summaries and total matching count.

    """
    # Resolve names by operation kind while retaining missing and tombstoned targets.
    resource_name = case(
        (
            col(Operation.kind).in_([OperationKind.organization_create, OperationKind.organization_delete]),
            select(col(Organization.name)).where(col(Organization.id) == col(Operation.target_id)).correlate(Operation).scalar_subquery(),
        ),
        (
            col(Operation.kind) == OperationKind.solution_delete,
            select(col(Solution.name)).where(col(Solution.id) == col(Operation.target_id)).correlate(Operation).scalar_subquery(),
        ),
        (
            # Deployment targets identify revisions rather than Solutions.
            col(Operation.kind) == OperationKind.solution_deploy,
            # Deployment operations reference a revision rather than its parent Solution.
            select(col(Solution.name))
            .join(Revision, col(Revision.solution_id) == col(Solution.id))
            .where(col(Revision.id) == col(Operation.target_id))
            .correlate(Operation)
            .scalar_subquery(),
        ),
    )

    # Match literal operation kinds and resource names, including retained deleted targets.
    query = select(Operation, resource_name)
    if search:
        query = query.where(or_(col(Operation.kind).icontains(search, autoescape=True), resource_name.icontains(search, autoescape=True)))

    # Load only fields needed by the operation response and its derived status.
    statement = (
        query.options(
            load_only(
                attr(Operation.id),
                attr(Operation.kind),
                attr(Operation.target_id),
                attr(Operation.failed),
                attr(Operation.lease_expires_at),
                attr(Operation.created_at),
                # Include completion state without loading unrelated resource credentials.
                attr(Operation.finished_at),
            ),
        )
        # Stable ordering prevents equal timestamps from shifting page boundaries.
        .order_by(col(Operation.created_at).desc(), col(Operation.id).desc())
        .offset(pagination.offset)
        .limit(pagination.page_size)
    )
    result = await session.execute(statement)

    # Enrich operation data while leaving response validation to the route.
    items: list[dict[str, object]] = [
        {
            "id": operation.id,
            "kind": operation.kind,
            "target_id": operation.target_id,
            "resource_name": resource_name,
            "status": operation.status,
            "failed": operation.failed,
            "created_at": operation.created_at,
            # Completion remains absent while work is pending or leased.
            "finished_at": operation.finished_at,
        }
        for operation, resource_name in result
    ]

    # Count matches before pagination using the same search filters.
    count_result = await session.execute(query.with_only_columns(func.count(), maintain_column_froms=True))
    return items, count_result.scalar_one()


async def enqueue(session: AsyncSession, *, kind: OperationKind, target_id: UUID, allocation: dict[str, int] | None = None) -> Operation:
    """Queue fresh Organization reconciliation and reuse other visible unfinished work.

    Returns:
        The newly queued operation or an existing reusable unfinished operation.

    """
    # Mutable Organization state needs fresh work even when an earlier reconciliation is active.
    if kind != OperationKind.organization_create:
        operation = await session.scalar(
            select(Operation)
            .where(col(Operation.kind) == kind, col(Operation.target_id) == target_id, col(Operation.finished_at).is_(None))
            .order_by(col(Operation.created_at), col(Operation.id))
            .limit(1),
        )

        # Reuse unfinished work instead of enqueuing a duplicate command.
        if operation is not None:
            return operation

    # Duplicate requests may queue repeated reconciliation; handlers must remain idempotent.
    operation = Operation(kind=kind, target_id=target_id, allocation=allocation)
    session.add(operation)
    return operation


async def claim(session: AsyncSession) -> Operation | None:
    """Claim the next unfinished Operation.

    Returns:
        The leased operation, or None if no claim is available or a competing worker wins.

    """
    # A single active lease prevents conflicting provider and gateway mutations across Platform replicas.
    now = datetime.now(UTC)

    # Classify the active lease, expired lease, or next Operation.
    operation = await session.scalar(
        select(Operation)
        .where(col(Operation.finished_at).is_(None))
        .order_by(
            case((col(Operation.lease_expires_at) > now, 0), (col(Operation.lease_expires_at).is_not(None), 1), else_=2),
            col(Operation.created_at).asc(),
            col(Operation.id).asc(),
        )
        .limit(1),
    )

    # An active lease belongs to another worker.
    if operation is None or (operation.lease_expires_at is not None and operation.lease_expires_at > now):
        return None

    # Reclaim expired work or acquire unleased work without racing another scheduler.
    result = cast(
        "CursorResult[tuple[object, ...]]",
        await session.execute(
            update(Operation)
            .where(
                col(Operation.id) == operation.id,
                col(Operation.finished_at).is_(None),
                or_(col(Operation.lease_expires_at).is_(None), col(Operation.lease_expires_at) <= now),
            )
            # Claim only work whose lease is still available at update time.
            .values(lease_expires_at=now.replace(microsecond=0) + timedelta(minutes=30)),
        ),
    )
    if result.rowcount != 1:
        return None

    return operation


def _leased_operation_update(operation: Operation, now: datetime) -> Update:
    """Return the guarded update used only while the current worker owns a lease.

    Returns:
        An update restricted to the unfinished operation and its current unexpired lease.

    """
    return (
        update(Operation)
        .where(
            col(Operation.id) == operation.id,
            col(Operation.lease_expires_at) == operation.lease_expires_at,
            col(Operation.lease_expires_at) > now,
            col(Operation.finished_at).is_(None),
        )
        .execution_options(synchronize_session=False)
    )


async def complete(session: AsyncSession, operation: Operation) -> bool:
    """Complete one operation while the caller owns its unexpired lease.

    Returns:
        Whether the terminal transition was accepted under the caller's lease.

    """
    # Complete only the currently leased operation.
    now = datetime.now(UTC)
    result = cast(
        "CursorResult[tuple[object, ...]]",
        await session.execute(_leased_operation_update(operation, now).values(finished_at=now, lease_expires_at=None)),
    )
    if result.rowcount != 1:
        return False

    # A request can reuse this lease after its handler already skipped an outdated target.
    # Recheck desired state at completion so that request cannot disappear with the lease.
    if operation.kind != OperationKind.solution_deploy:
        return True

    # Resolve revision ownership without decrypting its unused runtime environments.
    solution_id = await session.scalar(select(col(Revision.solution_id)).where(col(Revision.id) == operation.target_id))
    if solution_id is None:
        return True

    # Refresh the desired relation under the existing lock, including any state cached before a commit.
    solution = await session.get(
        Solution,
        solution_id,
        options=(
            defer(attr(Solution.secrets)),
            selectinload(attr(Solution.desired_revision)).load_only(attr(Revision.failed), raiseload=True),
        ),
        populate_existing=True,
        with_for_update=True,
    )

    # Removed Solutions no longer need deployment bookkeeping.
    if solution is None or solution.deleted_at is not None:
        return True

    target_id = solution.effective_revision_id
    if target_id is not None and target_id != solution.deployed_revision_id:
        await enqueue(session, kind=OperationKind.solution_deploy, target_id=target_id)

    return True


async def release(session: AsyncSession, operation: Operation) -> bool:
    """Release one interrupted Operation for another worker to resume.

    Returns:
        Whether the caller's leased operation was released.

    """
    # Release only work still owned by this worker.
    now = datetime.now(UTC)
    result = cast(
        "CursorResult[tuple[object, ...]]",
        await session.execute(_leased_operation_update(operation, now).values(lease_expires_at=None)),
    )
    return result.rowcount == 1


async def has_pending_allocation(session: AsyncSession, organization_id: UUID) -> bool:
    """Check for unfinished capacity reconciliation, including unleased work.

    Returns:
        Whether the Organization has a pending allocation operation.

    """
    pending = await session.scalar(
        select(col(Operation.id))
        .where(
            col(Operation.target_id) == organization_id,
            col(Operation.kind) == OperationKind.organization_create,
            col(Operation.finished_at).is_(None),
            col(Operation.allocation).is_not(None),
        )
        .limit(1),
    )
    return pending is not None


async def fail(session: AsyncSession, operation: Operation, reason: str) -> bool:
    """Fail one leased Operation.

    Returns:
        Whether the failure transition was accepted under the caller's lease.

    """
    # Mark only an unfinished Operation that remains leased terminal.
    now = datetime.now(UTC)
    result = cast(
        "CursorResult[tuple[object, ...]]",
        await session.execute(
            _leased_operation_update(operation, now).values(
                failed=(reason.strip() or "Operation failed")[:500],
                finished_at=now,
                lease_expires_at=None,
            ),
        ),
    )

    # Publish failure only when this worker completed the pending operation.
    if result.rowcount != 1:
        return False

    # Expose failed creation on its target without changing deletion lifecycle state.
    if operation.kind == OperationKind.organization_create and not await has_pending_allocation(session, operation.target_id):
        await session.execute(
            update(Organization)
            .where(col(Organization.id) == operation.target_id, col(Organization.status) == Status.creating)
            .values(status=Status.failed),
        )

    # Persist recovery alongside failure, including timeout failures from jobs.execute.
    # A failed restoration remains failed and never recursively schedules itself.
    if operation.kind != OperationKind.solution_deploy:
        return True

    # Load observed revision state without decrypting runtime environments.
    revision = await session.get(
        Revision,
        operation.target_id,
        options=(load_only(attr(Revision.id), attr(Revision.solution_id), attr(Revision.deployed_at)),),
    )
    if revision is None:
        return True
    if revision.deployed_at is None:
        revision.failed = True

    # Preserve the Solution lock and audit fields without loading unused runtime secrets.
    solution = await session.get(Solution, revision.solution_id, options=(defer(attr(Solution.secrets)),), with_for_update=True)
    if solution is None or solution.deleted_at is not None:
        return True

    solution.status = Status.failed
    if revision.deployed_at is None and solution.deployed_revision_id is not None:
        await enqueue(session, kind=OperationKind.solution_deploy, target_id=solution.deployed_revision_id)

    return True
