import pytest
import asyncio
from http import HTTPStatus
from uuid import UUID
from types import SimpleNamespace
from fastapi import HTTPException
from datetime import UTC, datetime, timedelta
from factories import queue_operation, create_organization
from contextlib import asynccontextmanager
from src.operations import databases, hibernation
from collections.abc import AsyncGenerator
from src.models.statuses import Status
from src.database.session import session_scope
from sqlalchemy.ext.asyncio import AsyncSession
from src.models.organizations import DatabaseState
from src.database.models.users import User
from src.database.models.organizations import Organization, OrganizationActivity


async def run_sweep(monkeypatch: pytest.MonkeyPatch) -> None:
    """Run the public worker until its first completed sweep reaches the timer."""

    async def stop(_delay: float) -> None:
        """Cancel the worker instead of waiting for another sweep.

        Raises:
            asyncio.CancelledError: After the real sweep finishes.

        """
        raise asyncio.CancelledError

    monkeypatch.setattr(hibernation, "asyncio", SimpleNamespace(timeout=asyncio.timeout, sleep=stop))
    with pytest.raises(asyncio.CancelledError):
        await hibernation.run()


@pytest.mark.parametrize(
    ("age", "paid", "pending", "expected"),
    [(71, False, False, False), (72, False, False, True), (73, True, False, False), (73, False, True, False)],
)
@pytest.mark.usefixtures("database_runtime")
async def test_sleep_eligibility(
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
    age: int,
    *,
    paid: bool,
    pending: bool,
    expected: bool,
) -> None:
    """Sleep only idle free tenants without unfinished lifecycle work."""
    # Arrange
    organization = await create_organization(users[0])
    async with session_scope() as session:
        current = await session.get(Organization, organization.id)
        assert current is not None
        current.status = Status.running
        current.database_state = DatabaseState.available
        current.last_active_at = datetime.now(UTC) - timedelta(hours=age)
        current.stripe_payment_method_id = "pm_authorized" if paid else None
        await session.commit()
    if pending:
        await queue_operation(target_id=organization.id)
    stopped: list[UUID] = []

    async def idle(_client: object, _organization: Organization) -> bool:
        """Represent a quiescent external compute boundary.

        Returns:
            True to admit the database to the idle check.

        """
        return True

    async def hibernate(_client: object, organization_id: UUID) -> bool:
        """Record annotation mutation without touching Kubernetes.

        Returns:
            True to acknowledge managed provider hibernation.

        """
        stopped.append(organization_id)
        return True

    monkeypatch.setattr(hibernation.database_resources, "idle", idle)
    monkeypatch.setattr(hibernation.database_resources, "hibernate", hibernate)

    # Act
    await run_sweep(monkeypatch)

    # Assert
    assert stopped == ([organization.id] if expected else [])
    async with session_scope() as session:
        current = await session.get(Organization, organization.id)
        assert current is not None
        assert current.database_state == (DatabaseState.sleeping if expected else DatabaseState.available)


@pytest.mark.usefixtures("database_runtime")
async def test_paid_sleeping_organization_wakes_with_pending_work(users: tuple[User, User, User], monkeypatch: pytest.MonkeyPatch) -> None:
    """Resume paid databases even when lifecycle work is waiting."""
    # Arrange
    organization = await create_organization(users[0])
    async with session_scope() as session:
        current = await session.get(Organization, organization.id)
        assert current is not None
        current.status = Status.running
        current.database_state = DatabaseState.sleeping
        current.stripe_payment_method_id = "pm_authorized"
        await session.commit()
    await queue_operation(target_id=organization.id)
    resumed: list[UUID] = []

    async def wake(_client: object, organization_id: UUID) -> None:
        """Record the external wake mutation without touching Kubernetes."""
        resumed.append(organization_id)

    monkeypatch.setattr(hibernation.database_resources, "wake", wake)

    # Act
    await run_sweep(monkeypatch)

    # Assert
    assert resumed == [organization.id]
    async with session_scope() as session:
        current = await session.get(Organization, organization.id)
        assert current is not None
        assert current.database_state == DatabaseState.available


async def test_activity_does_not_starve_reconciliation(users: tuple[User, User, User]) -> None:
    """Normal requests reset inactivity without borrowing or blocking transition ownership."""
    # Arrange
    organization = await create_organization(users[0])
    async with session_scope() as session:
        current = await session.get(Organization, organization.id)
        assert current is not None
        current.database_state = DatabaseState.available
        current.last_active_at = datetime.now(UTC) - timedelta(hours=73)
        await session.commit()
    started = datetime.now(UTC)

    # Act
    async with asyncio.timeout(3), databases.reconciling(organization.id) as lease:
        assert lease is not None
        await hibernation.ensure_ready(organization.id)
        await hibernation.ensure_ready(organization.id)
        async with session_scope() as session:
            assert await lease.owned(session)
    async with databases.reconciling(organization.id) as lease:
        assert lease is not None

    # Assert
    async with session_scope() as session:
        current = await session.get(Organization, organization.id)
        assert current is not None
        assert current.last_active_at >= started
        assert await session.get(OrganizationActivity, organization.id) is None


@pytest.mark.usefixtures("database_runtime")
async def test_failed_visit_wake_returns_service_unavailable_and_retries(
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Return a retryable visit failure without publishing false database availability."""
    # Arrange
    organization = await create_organization(users[0])
    async with session_scope() as session:
        current = await session.get(Organization, organization.id)
        assert current is not None
        current.status = Status.running
        current.database_state = DatabaseState.sleeping
        await session.commit()
    ready = False

    async def wake(_client: object, _organization_id: UUID) -> None:
        """Accept the external owned annotation removal."""

    async def wait_ready(_client: object, _organization_id: UUID) -> None:
        """Fail the first readiness attempt after annotation removal.

        Raises:
            RuntimeError: On the first attempt, to model interrupted wake readiness.

        """
        if not ready:
            msg = "not ready"
            raise RuntimeError(msg)

    monkeypatch.setattr(hibernation.database_resources, "wake", wake)
    monkeypatch.setattr(hibernation.database_resources, "wait_ready", wait_ready)

    # Act
    with pytest.raises(HTTPException) as error:
        await hibernation.touch(organization.id)
    assert error.value.status_code == HTTPStatus.SERVICE_UNAVAILABLE
    async with session_scope() as session:
        current = await session.get(Organization, organization.id)
        assert current is not None
        assert current.database_state == DatabaseState.waking
        last_active_at = current.last_active_at
        assert await session.get(OrganizationActivity, organization.id) is None
    ready = True
    await run_sweep(monkeypatch)

    # Assert
    async with session_scope() as session:
        current = await session.get(Organization, organization.id)
        assert current is not None
        assert current.database_state == DatabaseState.available
        assert current.last_active_at == last_active_at


@pytest.mark.usefixtures("database_runtime")
@pytest.mark.parametrize("visit", [False, True], ids=["payment-authorized", "new-visit"])
async def test_activity_during_idle_check_prevents_sleep(
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
    *,
    visit: bool,
) -> None:
    """Recheck billing and activity after slow Kubernetes eligibility checks."""
    # Arrange
    organization = await create_organization(users[0])
    async with session_scope() as session:
        current = await session.get(Organization, organization.id)
        assert current is not None
        current.status = Status.running
        current.database_state = DatabaseState.available
        current.last_active_at = datetime.now(UTC) - timedelta(hours=73)
        await session.commit()

    async def idle(_client: object, _organization: Organization) -> bool:
        """Change eligibility while the external lookup is in flight.

        Returns:
            True after mutating the state that the real admission check must revalidate.

        """
        if visit:
            await hibernation.ensure_ready(organization.id)
        else:
            async with session_scope() as session:
                current = await hibernation.organizations.lock_row(session, organization.id)
                assert current is not None
                current.stripe_payment_method_id = "pm_authorized"
                await session.commit()
        return True

    async def hibernate(_client: object, _organization_id: UUID) -> bool:
        """Reject any attempt to shut down the newly paid database."""
        pytest.fail("Billing-authorized databases must not sleep")

    monkeypatch.setattr(hibernation.database_resources, "idle", idle)
    monkeypatch.setattr(hibernation.database_resources, "hibernate", hibernate)

    # Act
    await run_sweep(monkeypatch)

    # Assert
    async with session_scope() as session:
        current = await session.get(Organization, organization.id)
        assert current is not None
        assert current.database_state == DatabaseState.available
        assert current.stripe_payment_method_id == (None if visit else "pm_authorized")


async def test_metadata_visit_permits_failed_provisioning_but_sql_work_does_not(users: tuple[User, User, User]) -> None:
    """A failed database must not prevent metadata access or falsely admit SQL work."""
    # Arrange
    organization = await create_organization(users[0])
    started = datetime.now(UTC)

    # Act
    await hibernation.touch(organization.id)
    with pytest.raises(HTTPException) as error:
        await hibernation.ensure_ready(organization.id)

    # Assert
    assert error.value.status_code == HTTPStatus.SERVICE_UNAVAILABLE
    async with session_scope() as session:
        current = await session.get(Organization, organization.id)
        assert current is not None
        assert current.last_active_at >= started
        assert current.database_state == DatabaseState.failed


@pytest.mark.usefixtures("database_runtime")
async def test_visit_after_sleep_intent_prevents_provider_shutdown(users: tuple[User, User, User], monkeypatch: pytest.MonkeyPatch) -> None:
    """Fence shutdown against activity committed between sleep intent and its provider write."""
    # Arrange
    organization = await create_organization(users[0])
    async with session_scope() as session:
        current = await session.get(Organization, organization.id)
        assert current is not None
        current.status = Status.running
        current.database_state = DatabaseState.available
        current.last_active_at = datetime.now(UTC) - timedelta(hours=73)
        await session.commit()
    visited = False

    @asynccontextmanager
    async def visiting_session() -> AsyncGenerator[AsyncSession]:
        """Commit an authorized visit immediately after durable sleep intent.

        Yields:
            The real session after arranging the concurrent authorized visit.

        """
        nonlocal visited
        async with session_scope() as session:
            try:
                yield session
            finally:
                intent = any(
                    isinstance(row, Organization) and row.database_state == DatabaseState.sleeping for row in session.identity_map.values()
                )
        if intent and not visited:
            visited = True
            async with session_scope() as session:
                current = await hibernation.organizations.lock_row(session, organization.id)
                assert current is not None
                current.last_active_at = datetime.now(UTC)
                await session.commit()

    async def idle(_client: object, _organization: Organization) -> bool:
        """Represent an idle provider before the visit arrives.

        Returns:
            True to model provider idleness before the concurrent visit.

        """
        return True

    async def hibernate(_client: object, _organization_id: UUID) -> bool:
        """Reject shutdown after a newer activity timestamp."""
        pytest.fail("Recent activity must prevent provider shutdown")

    monkeypatch.setattr(hibernation, "session_scope", visiting_session)
    monkeypatch.setattr(hibernation.database_resources, "idle", idle)
    monkeypatch.setattr(hibernation.database_resources, "hibernate", hibernate)

    # Act
    await run_sweep(monkeypatch)

    # Assert
    assert visited
    async with session_scope() as session:
        current = await session.get(Organization, organization.id)
        assert current is not None
        assert current.database_state == DatabaseState.available


@pytest.mark.parametrize("annotated", [False, True], ids=["crashed-before-provider-write", "already-asleep"])
@pytest.mark.usefixtures("database_runtime")
async def test_sweep_recovers_durable_sleep_intent(
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
    *,
    annotated: bool,
) -> None:
    """Finish crashed sleep transitions without waking databases that already hibernated."""
    # Arrange
    organization = await create_organization(users[0])
    async with session_scope() as session:
        current = await session.get(Organization, organization.id)
        assert current is not None
        current.status = Status.running
        current.database_state = DatabaseState.sleeping
        current.last_active_at = datetime.now(UTC) - timedelta(hours=73)
        await session.commit()
    stopped: list[UUID] = []

    async def hibernated(_client: object, _organization_id: UUID) -> bool:
        """Expose whether the previous worker reached its provider write.

        Returns:
            The configured provider hibernation annotation state.

        """
        return annotated

    async def idle(_client: object, _organization: Organization) -> bool:
        """Require fresh idle eligibility only when no provider sleep exists.

        Returns:
            True after checking that eligibility is queried only for a new sleep.

        """
        assert not annotated
        return True

    async def hibernate(_client: object, organization_id: UUID) -> bool:
        """Complete the previously interrupted annotation mutation.

        Returns:
            True to acknowledge the recovered provider sleep write.

        """
        stopped.append(organization_id)
        return True

    async def wake(_client: object, _organization_id: UUID) -> None:
        """Reject sweeps that wake an already sleeping free Organization."""
        pytest.fail("Sleeping free databases must not wake during inactivity sweeps")

    monkeypatch.setattr(hibernation.database_resources, "hibernated", hibernated)
    monkeypatch.setattr(hibernation.database_resources, "idle", idle)
    monkeypatch.setattr(hibernation.database_resources, "hibernate", hibernate)
    monkeypatch.setattr(hibernation.database_resources, "wake", wake)

    # Act
    await run_sweep(monkeypatch)

    # Assert
    assert stopped == ([] if annotated else [organization.id])
    async with session_scope() as session:
        current = await session.get(Organization, organization.id)
        assert current is not None
        assert current.database_state == DatabaseState.sleeping
