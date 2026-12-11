import asyncio
import contextlib
from uuid import UUID
from fastapi import HTTPException
from datetime import UTC, datetime, timedelta
from sqlmodel import col
from sqlalchemy import text, delete, update
from dataclasses import dataclass
from kr8s.asyncio import Api
from src.kubernetes import databases as database_resources
from collections.abc import AsyncGenerator
from src.models.statuses import Status
from src.database.session import session_scope
from src.database.services import organizations
from sqlalchemy.ext.asyncio import AsyncSession
from src.models.organizations import DatabaseState
from src.database.models.organizations import Organization, OrganizationActivity

TRANSITION_LEASE_DURATION = timedelta(seconds=180)


@dataclass
class Lease:
    """Fence an exclusive transition using its last committed expiry as an ownership token."""

    organization_id: UUID
    expires_at: datetime
    lost: bool = False

    async def owned(self, session: AsyncSession) -> bool:
        """Check ownership after the caller locks the Organization.

        Returns:
            Whether the persisted lease still matches this worker and has not expired.

        """
        # Expired workers cannot publish results or renew a replacement worker's lease.
        row = await session.get(OrganizationActivity, self.organization_id, populate_existing=True)
        return row is not None and row.expires_at == self.expires_at and row.expires_at > datetime.now(UTC)

    async def check(self) -> None:
        """Reject stale transition workers immediately before external operations.

        Raises:
            RuntimeError: If the Organization is absent or deleted, or the transition lease was lost.

        """
        # Release the admission lock before external I/O; Kubernetes still needs its own strict fencing.
        async with session_scope() as session:
            organization = await organizations.lock_row(session, self.organization_id)
            if organization is None or organization.deleted_at is not None or self.lost or not await self.owned(session):
                msg = "Organization transition lease was lost"
                raise RuntimeError(msg)

    @contextlib.asynccontextmanager
    async def maintain(self) -> AsyncGenerator[None]:
        """Renew a lease and interrupt its work if persistence or ownership is lost.

        Yields:
            None while background renewal protects the caller's transition.

        Raises:
            RuntimeError: If the lease is already lost or expired, no owner task exists, or renewal loses ownership.

        """
        # Associate lease loss with the operation task that owns this maintenance scope.
        if self.lost or self.expires_at <= datetime.now(UTC):
            msg = "Organization activity lease was lost"
            raise RuntimeError(msg)
        task = asyncio.current_task()
        if task is None:
            msg = "Organization activity requires an asynchronous task"
            raise RuntimeError(msg)

        async def renew() -> None:
            """Extend the lease only while this worker still owns it.

            Raises:
                RuntimeError: If the persisted transition lease no longer belongs to this worker.

            """
            try:
                while True:
                    await asyncio.sleep(30)

                    # Bound renewal so a stalled database cannot hold the owner indefinitely.
                    async with asyncio.timeout(30), session_scope() as session:
                        await organizations.lock_row(session, self.organization_id)

                        # Renewal must not extend a replacement owner's lease.
                        if not await self.owned(session):
                            msg = "Organization activity lease was lost"
                            raise RuntimeError(msg)
                        expires_at = datetime.now(UTC).replace(microsecond=0) + TRANSITION_LEASE_DURATION
                        await session.execute(
                            update(OrganizationActivity)
                            .where(col(OrganizationActivity.organization_id) == self.organization_id)
                            # Renew only the current Organization's activity row.
                            .values(expires_at=expires_at),
                        )
                        self.expires_at = expires_at
                        await session.commit()
            except Exception:
                # Losing renewal cancels the operation still running under this lease.
                self.lost = True
                if not task.done():
                    task.cancel()
                raise

        renewal = asyncio.create_task(renew())

        # Keep renewal alive for the full operation scope, including cancellation cleanup.
        try:
            yield
        finally:
            try:
                renewal.cancel()

                # Reap the renewal task before releasing its activity lease.
                with contextlib.suppress(asyncio.CancelledError):
                    await renewal

            # Conditional release cannot delete a replacement lease after crash recovery.
            finally:
                async with session_scope() as session:
                    organization = await organizations.lock_row(session, self.organization_id)

                    # Delete only the activity row protected by this lease.
                    if organization is not None and await self.owned(session):
                        await session.execute(
                            delete(OrganizationActivity).where(col(OrganizationActivity.organization_id) == self.organization_id),
                        )
                    await session.commit()


async def claim(session: AsyncSession, organization_id: UUID) -> Lease | None:
    """Claim the exclusive transition lease after the caller locks its Organization.

    Returns:
        The newly admitted lease, or None if another unexpired lease exists.

    """
    # The Organization UUID reserves one lease slot for exclusive database transitions.
    now = datetime.now(UTC)
    row = await session.get(OrganizationActivity, organization_id, populate_existing=True)
    if row is not None and row.expires_at > now:
        return None

    # Reserve the transition by inserting or renewing expired activity.
    expires_at = now.replace(microsecond=0) + TRANSITION_LEASE_DURATION
    if row is None:
        row = OrganizationActivity(organization_id=organization_id, expires_at=expires_at)
        session.add(row)
    else:
        row.expires_at = expires_at
    await session.flush()
    return Lease(organization_id, row.expires_at)


@contextlib.asynccontextmanager
async def deleting(organization_id: UUID) -> AsyncGenerator[None]:
    """Drain admitted work and fence database transitions during destructive cleanup.

    Yields:
        None under an exclusive deletion lease, or immediately if the Organization is already absent.

    Raises:
        HTTPException: With status 403 if cleanup targets an active Organization.

    """
    # Serialize deletion eligibility and lease admission under the same Organization lock.
    while True:
        async with session_scope() as session:
            organization = await organizations.lock_row(session, organization_id)

            # An absent Organization has already completed cleanup.
            if organization is None:
                break

            # Lifecycle cleanup must never remove an active tenant database.
            if organization.deleted_at is None:
                raise HTTPException(status_code=403, detail="Active Organizations cannot be deleted by lifecycle cleanup")
            lease = await claim(session, organization_id)
            await session.commit()

        # Hold the admitted deletion lease throughout external cleanup.
        if lease is not None:
            async with lease.maintain():
                yield
            return
        await asyncio.sleep(0.5)

    # An already-removed Organization needs no external deletion lease.
    yield


@contextlib.asynccontextmanager
async def reconciling(organization_id: UUID) -> AsyncGenerator[Lease | None]:
    """Hold the Organization transition lease throughout preparation and reconciliation.

    Yields:
        The exclusive transition lease, or None if the Organization is absent or deleted.

    """
    # Admit reconciliation under the same lock as destructive database transitions.
    while True:
        async with session_scope() as session:
            organization = await organizations.lock_row(session, organization_id)
            if organization is None or organization.deleted_at is not None:
                yield None
                return
            lease = await claim(session, organization_id)
            await session.commit()

        # Keep exclusive ownership through provider changes and their publication.
        if lease is not None:
            async with lease.maintain():
                yield lease
            return
        await asyncio.sleep(0.5)


async def resume(lease: Lease, organization: Organization, cluster: Api) -> None:
    """Wake retained resources and publish availability only after a SQL readiness probe.

    Raises:
        RuntimeError: If the Organization is absent or deleted, the transition lease is lost, or the database is manually hibernated.

    """
    # Persist recoverable intent before provider I/O so interrupted workers can retry.
    async with session_scope() as session:
        current = await organizations.lock_row(session, organization.id)
        if current is None or current.deleted_at is not None or not await lease.owned(session):
            msg = "Organization transition lease was lost"
            raise RuntimeError(msg)
        current.database_state = DatabaseState.waking
        await session.commit()

    # Bound both annotation removal and the first verified tenant connection.
    async with asyncio.timeout(130):
        # Hold admission ownership across the short annotation write to fence stale workers.
        async with asyncio.timeout(30), session_scope() as session:
            current = await organizations.lock_row(session, organization.id)
            if current is None or current.deleted_at is not None or not await lease.owned(session):
                msg = "Organization transition lease was lost"
                raise RuntimeError(msg)
            await database_resources.wake(cluster, organization.id)
        await database_resources.wait_ready(cluster, organization.id)
        async with database_resources.connection(organization, cluster) as database, database.connection(organization.id.hex) as sql:
            await sql.execute(text("SELECT 1"))

    # Never let a stale worker publish readiness after replacement or deletion.
    async with session_scope() as session:
        current = await organizations.lock_row(session, organization.id)
        if current is None or current.deleted_at is not None or not await lease.owned(session):
            msg = "Organization transition lease was lost"
            raise RuntimeError(msg)
        current.database_state = DatabaseState.available
        await session.commit()


async def prepare(lease: Lease, organization: Organization, cluster: Api, database_storage_class: str) -> None:
    """Prepare the captured database assignment under the caller's admitted lease.

    Raises:
        RuntimeError: If the Organization is absent or deleted, or the transition lease is lost before publication.

    """
    # Resume managed sleep without recreating persistent database resources.
    if organization.database_state in {DatabaseState.sleeping, DatabaseState.waking}:
        await resume(lease, organization, cluster)
        return

    # Verify available infrastructure without repeating initialization or changing its published state.
    if organization.database_state == DatabaseState.available:
        await lease.check()
        await database_resources.wait_ready(cluster, organization.id)
        return
    organization_id = organization.id

    # Keep provisioning failure separate from later capacity or storage failures.
    try:
        await lease.check()

        # New infrastructure needs provisioning before PostgreSQL initialization.
        if organization.status != Status.running:
            await database_resources.apply(
                cluster,
                organization_id,
                organization.database_password,
                database_storage_class,
                storage_bytes=organization.database_storage_bytes,
                cpu_millicores=organization.database_cpu_millicores,
                ram_bytes=organization.database_ram_bytes,
            )

        await database_resources.wait_ready(cluster, organization_id)
        async with database_resources.connection(organization, cluster) as database:
            if organization.status != Status.running:
                await lease.check()
                await database.prepare_organization_database(organization_id)

            # Verify the tenant connection immediately before publication.
            await lease.check()
            async with asyncio.timeout(10), database.connection(organization_id.hex) as sql:
                await sql.execute(text("SELECT 1"))

            # Publish readiness independently from confirmed allocation.
            async with session_scope() as session:
                current = await organizations.lock_row(session, organization_id)
                if current is None or current.deleted_at is not None or not await lease.owned(session):
                    msg = "Organization transition lease was lost"
                    raise RuntimeError(msg)
                current.database_state = DatabaseState.available
                await session.commit()

    # Interrupted provisioning is retried without changing a replacement worker's state.
    except BaseException:
        async with session_scope() as session:
            current = await organizations.lock_row(session, organization_id)
            if current is not None and await lease.owned(session):
                current.database_state = DatabaseState.failed
            await session.commit()
        raise
