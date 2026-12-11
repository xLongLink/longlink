import asyncio
import logging
from uuid import UUID
from typing import TYPE_CHECKING
from fastapi import HTTPException
from datetime import UTC, datetime, timedelta
from sqlmodel import col
from sqlalchemy import or_, select
from src.kubernetes import client
from src.kubernetes import databases as database_resources
from src.operations import databases
from src.models.statuses import Status
from src.database.session import session_scope
from src.database.services import organizations
from src.models.organizations import DatabaseState
from src.database.models.solutions import Revision, Solution
from src.database.models.operations import Operation
from src.database.models.organizations import Organization

if TYPE_CHECKING:
    from kr8s.asyncio import Api

logger = logging.getLogger(__name__)
INACTIVITY = timedelta(hours=72)
ADMISSION_TIMEOUT = 150


async def wake(organization_id: UUID) -> None:
    """Resume managed sleep, including an interrupted previous wake attempt.

    Raises:
        HTTPException: With status 404 if the Organization is absent or deleted.

    """
    # Exclusive transitions prevent wake and sleep from modifying annotations concurrently.
    async with asyncio.timeout(ADMISSION_TIMEOUT), databases.reconciling(organization_id) as lease:
        if lease is None:
            raise HTTPException(status_code=404, detail="Organization not found")
        async with session_scope() as session:
            target = await organizations.infrastructure(session, organization_id)
        if target is None:
            raise HTTPException(status_code=404, detail="Organization not found")
        organization, compute = target
        if organization.database_state in {DatabaseState.sleeping, DatabaseState.waking}:
            cluster = await client.api(compute.kubeconfig)
            await databases.resume(lease, organization, cluster)


async def touch(organization_id: UUID) -> None:
    """Record an authorized visit without requiring unfinished provisioning to be ready.

    Raises:
        HTTPException: With status 404 for a missing Organization or 503 if a sleeping database cannot be resumed.

    """
    # Metadata visits reset the grace period even while provisioning has not completed.
    async with session_scope() as session:
        organization = await organizations.lock_row(session, organization_id)
        if organization is None or organization.deleted_at is not None:
            raise HTTPException(status_code=404, detail="Organization not found")
        organization.last_active_at = datetime.now(UTC)
        sleeping = organization.database_state in {DatabaseState.sleeping, DatabaseState.waking}
        await session.commit()
    if sleeping:
        try:
            await wake(organization_id)
        except HTTPException:
            raise
        except Exception as error:
            raise HTTPException(status_code=503, detail="Organization database is unavailable; retry shortly") from error


async def ensure_ready(organization_id: UUID) -> None:
    """Record activity and resume managed sleep before database-dependent work.

    Raises:
        HTTPException: With status 404 for a missing Organization or 503 if the database is unavailable or cannot be resumed.

    """
    # A recent visit excludes sleep without holding a lease for the whole request.
    try:
        async with asyncio.timeout(ADMISSION_TIMEOUT):
            await touch(organization_id)
            async with session_scope() as session:
                organization = await session.get(Organization, organization_id)
                if organization is None or organization.deleted_at is not None:
                    raise HTTPException(status_code=404, detail="Organization not found")
                if organization.database_state != DatabaseState.available:
                    raise HTTPException(status_code=503, detail="Organization database is unavailable")
    except HTTPException:
        raise
    except Exception as error:
        raise HTTPException(status_code=503, detail="Organization database is unavailable; retry shortly") from error


async def _sweep(organization_id: UUID) -> None:
    """Recheck inactivity under an exclusive, renewable transition lease."""
    # Skip transitions already owned by another worker.
    async with session_scope() as session:
        organization = await organizations.lock_row(session, organization_id)
        if organization is None or organization.deleted_at is not None or organization.status != Status.running:
            return
        paid = organization.stripe_payment_method_id is not None
        sleeping = organization.database_state in {DatabaseState.sleeping, DatabaseState.waking}
        if not sleeping and (paid or organization.last_active_at > datetime.now(UTC) - INACTIVITY):
            return
        if not paid and organization.database_state != DatabaseState.waking:
            pending = await session.scalar(
                select(col(Operation.id))
                .where(
                    col(Operation.finished_at).is_(None),
                    or_(
                        col(Operation.target_id) == organization_id,
                        col(Operation.target_id).in_(select(col(Solution.id)).where(col(Solution.organization_id) == organization_id)),
                        col(Operation.target_id).in_(
                            select(col(Revision.id))
                            .join(Solution, col(Revision.solution_id) == col(Solution.id))
                            .where(col(Solution.organization_id) == organization_id),
                        ),
                    ),
                )
                .limit(1),
            )
            if pending is not None:
                return
        lease = await databases.claim(session, organization_id)
        await session.commit()
    if lease is None:
        return

    # Keep transition ownership through the provider mutation.
    async with lease.maintain():
        async with asyncio.timeout(30), session_scope() as session:
            target = await organizations.infrastructure(session, organization_id)
        if target is None:
            return
        organization, compute = target
        cluster = await client.api(compute.kubeconfig)
        if paid or organization.database_state == DatabaseState.waking:
            await databases.resume(lease, organization, cluster)
            return
        await _sleep(lease, organization, cluster)


async def _sleep(lease: databases.Lease, organization: Organization, cluster: "Api") -> None:
    """Recheck shutdown eligibility and fence the recoverable provider sleep write.

    Raises:
        RuntimeError: If the transition lease is lost before the provider write or state publication.

    """
    organization_id = organization.id
    if organization.database_state == DatabaseState.sleeping:
        async with asyncio.timeout(30):
            if await database_resources.hibernated(cluster, organization_id):
                return

        # Recover an interrupted sleep write before rechecking all shutdown eligibility.
        async with session_scope() as session:
            current = await organizations.lock_row(session, organization_id)
            if current is None or current.deleted_at is not None or not await lease.owned(session):
                msg = "Organization transition lease was lost"
                raise RuntimeError(msg)
            current.database_state = DatabaseState.available
            await session.commit()
        organization.database_state = DatabaseState.available
    if organization.database_state != DatabaseState.available:
        return
    async with asyncio.timeout(30):
        if not await database_resources.idle(cluster, organization):
            return

    # Recheck payment authorization and inactivity after external eligibility checks.
    async with session_scope() as session:
        current = await organizations.lock_row(session, organization_id)
        if (
            current is None
            or current.deleted_at is not None
            or current.stripe_payment_method_id is not None
            or current.last_active_at > datetime.now(UTC) - INACTIVITY
            or not await lease.owned(session)
        ):
            return
        current.database_state = DatabaseState.sleeping
        await session.commit()

    # Persist intent first, then fence the bounded provider write against billing and lease replacement.
    async with asyncio.timeout(30), session_scope() as session:
        current = await organizations.lock_row(session, organization_id)
        if current is None or current.deleted_at is not None or not await lease.owned(session):
            msg = "Organization transition lease was lost"
            raise RuntimeError(msg)
        if current.stripe_payment_method_id is not None or current.last_active_at > datetime.now(UTC) - INACTIVITY:
            current.database_state = DatabaseState.available
            await session.commit()
            return
        try:
            managed = await database_resources.hibernate(cluster, organization_id)
        except BaseException:
            # A timed-out write may have applied; recover through a verified wake next sweep.
            current.database_state = DatabaseState.waking
            await session.commit()
            raise
        if not managed:
            current.database_state = DatabaseState.available
        await session.commit()


async def _reconcile() -> None:
    """Run one replica-safe inactivity sweep and recover paid sleeping databases."""
    # Include interrupted transitions even when their activity deadline has not elapsed.
    async with session_scope() as session:
        result = await session.scalars(
            select(col(Organization.id)).where(
                col(Organization.deleted_at).is_(None),
                col(Organization.status) == Status.running,
                or_(
                    col(Organization.last_active_at) <= datetime.now(UTC) - INACTIVITY,
                    col(Organization.database_state).in_((DatabaseState.sleeping, DatabaseState.waking)),
                ),
            ),
        )
        candidates = result.all()
    for organization_id in candidates:
        try:
            await _sweep(organization_id)
        except Exception:
            logger.exception("Organization database hibernation failed: %s", organization_id)


async def run() -> None:
    """Repeat replica-safe inactivity sweeps without blocking API startup."""
    # Keep scanning after transient database or infrastructure failures.
    while True:
        try:
            await _reconcile()
        except Exception:
            logger.exception("Organization database hibernation sweep failed")
        await asyncio.sleep(60)
