import pytest
import asyncio
import pytest_asyncio
from uuid import UUID
from types import SimpleNamespace
from fastapi import HTTPException
from datetime import UTC, datetime, timedelta
from factories import claim_operation, queue_operation, fetch_operations
from src.utils import jobs as operation_worker
from unittest.mock import AsyncMock, MagicMock
from src.models.operations import OperationKind, OperationStatus
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from src.database.models.operations import Operation


def leased_operation() -> Operation:
    """Build one claimed Operation.

    Returns:
        An Organization-create operation with a live one-minute worker lease.

    """
    return Operation(
        kind=OperationKind.organization_create,
        target_id=UUID("22222222-2222-2222-2222-222222222222"),
        lease_expires_at=datetime.now(UTC) + timedelta(minutes=1),
    )


async def test_execute_finishes_terminal_transition_when_cancelled(monkeypatch: pytest.MonkeyPatch, operation: Operation) -> None:
    """Finish the claimed Operation transition before propagating cancellation."""
    # Arrange
    started = asyncio.Event()
    release = asyncio.Event()
    complete = operation_worker.operations.complete

    complete_handler = AsyncMock()
    monkeypatch.setattr(operation_worker.organizations, "reconcile", complete_handler)

    async def delayed_complete(session: AsyncSession, claimed: Operation) -> bool:
        """Delay the terminal transition until after worker cancellation.

        Returns:
            The real completion result after the controlled persistence delay.

        """
        assert claimed.id == operation.id
        started.set()
        await release.wait()
        return await complete(session, claimed)

    monkeypatch.setattr(operation_worker.operations, "complete", delayed_complete)

    # Act
    execution = asyncio.create_task(operation_worker.execute(operation))
    try:
        await asyncio.wait_for(started.wait(), timeout=3)
        execution.cancel()
        await asyncio.sleep(0)
        execution.cancel()
        await asyncio.sleep(0)
        release.set()

        # Assert cancellation from the worker, never cancellation from the diagnostic timeout.
        with pytest.raises(asyncio.CancelledError):
            await asyncio.wait_for(asyncio.shield(execution), timeout=3)
    finally:
        # Unblock persistence and reap the worker even if an assertion or wait fails.
        release.set()
        execution.cancel()
        async with asyncio.timeout(3):
            await asyncio.gather(execution, return_exceptions=True)

    # Read the committed terminal outcome through an independent session.
    complete_handler.assert_awaited_once_with(operation)
    [persisted] = await fetch_operations()
    assert persisted.id == operation.id
    assert persisted.status == OperationStatus.completed
    assert persisted.finished_at is not None
    assert persisted.lease_expires_at is None


async def test_execute_preserves_cancellation_when_terminal_persistence_fails(
    monkeypatch: pytest.MonkeyPatch,
    operation: Operation,
) -> None:
    """Propagate cancellation when its protected terminal transition also fails."""
    # Arrange
    started = asyncio.Event()
    release = asyncio.Event()

    async def complete_handler(_operation: Operation) -> None:
        """Finish handler work before terminal persistence starts."""

    async def complete(_session: AsyncSession, _operation: Operation) -> bool:
        """Fail only after cancellation reaches the protected transition.

        Raises:
            RuntimeError: After cancellation reaches the protected persistence task.

        """
        started.set()
        await release.wait()
        msg = "database unavailable"
        raise RuntimeError(msg)

    monkeypatch.setattr(operation_worker.organizations, "reconcile", complete_handler)
    monkeypatch.setattr(operation_worker.operations, "complete", complete)

    # Act
    transition = asyncio.create_task(operation_worker.execute(operation))
    try:
        await asyncio.wait_for(started.wait(), timeout=3)
        transition.cancel()
        await asyncio.sleep(0)
        release.set()

        # Assert cancellation from the transition, never cancellation from the diagnostic timeout.
        with pytest.raises(asyncio.CancelledError):
            await asyncio.wait_for(asyncio.shield(transition), timeout=3)
    finally:
        # Unblock and reap the protected transition on failures as well as normal cancellation.
        release.set()
        transition.cancel()
        async with asyncio.timeout(3):
            await asyncio.gather(transition, return_exceptions=True)


@pytest_asyncio.fixture
async def operation(reset_db: async_sessionmaker[AsyncSession]) -> Operation:
    """Provide one persisted Operation with its active worker claim.

    Returns:
        The persisted operation after its worker claim is committed.

    """
    # Arrange the same committed queue and claim prerequisites for execution tests.
    queued = await queue_operation(target_id=UUID("22222222-2222-2222-2222-222222222222"))
    async with reset_db() as session:
        claimed = await operation_worker.operations.claim(session)
        await session.commit()
    assert claimed is not None
    assert claimed.id == queued.id
    assert claimed.status == OperationStatus.active
    return claimed


@pytest.mark.parametrize(
    ("kind", "module", "handler"),
    [
        (OperationKind.solution_deploy, "solutions", "deploy"),
        (OperationKind.solution_delete, "solutions", "delete"),
        (OperationKind.organization_create, "organizations", "reconcile"),
        (OperationKind.organization_delete, "organizations", "delete"),
    ],
)
@pytest.mark.usefixtures("reset_db")
async def test_execute_dispatches_claimed_work(monkeypatch: pytest.MonkeyPatch, kind: OperationKind, module: str, handler: str) -> None:
    """Dispatch each durable operation with its required argument and complete its lease."""
    # Arrange
    queued = await queue_operation(kind=kind, target_id=UUID("22222222-2222-2222-2222-222222222222"))
    claimed = await claim_operation()
    assert claimed is not None
    handlers = {
        ("solutions", "deploy"): AsyncMock(),
        ("solutions", "delete"): AsyncMock(),
        ("organizations", "reconcile"): AsyncMock(),
        ("organizations", "delete"): AsyncMock(),
    }
    for (module_name, handler_name), boundary in handlers.items():
        monkeypatch.setattr(getattr(operation_worker, module_name), handler_name, boundary)

    # Act
    await operation_worker.execute(claimed)

    # Assert
    argument = claimed if kind == OperationKind.organization_create else claimed.target_id
    handlers[module, handler].assert_awaited_once_with(argument)
    for name, boundary in handlers.items():
        if name != (module, handler):
            boundary.assert_not_awaited()
    [persisted] = await fetch_operations()
    assert persisted.id == queued.id
    assert persisted.status == OperationStatus.completed
    assert persisted.lease_expires_at is None


async def test_execute_fails_unsupported_operation_kind(operation: Operation) -> None:
    """Release unsupported queued work as a terminal failure instead of abandoning its lease."""
    # Arrange
    operation = operation.model_copy(update={"kind": "unsupported"})

    # Act
    await operation_worker.execute(operation)

    # Assert
    [persisted] = await fetch_operations()
    assert persisted.id == operation.id
    assert persisted.status == OperationStatus.failed
    assert persisted.failed == "Operation failed"
    assert persisted.lease_expires_at is None


HANDLER_FAILURES = [
    pytest.param(HTTPException(status_code=403, detail="workload deployment failed"), "workload deployment failed", id="http-error"),
    pytest.param(RuntimeError("private provider diagnostic must not leak"), "Operation failed", id="unexpected-error"),
]


# Handler failures persist a stable queue-visible reason.
@pytest.mark.parametrize(("failure", "expected_reason"), HANDLER_FAILURES)
async def test_execute_persists_handler_failure(
    monkeypatch: pytest.MonkeyPatch,
    operation: Operation,
    failure: HTTPException | RuntimeError,
    expected_reason: str,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Persist a handler failure as the one claimed Operation's terminal outcome."""

    # Arrange
    def failing_handler(claimed: Operation) -> None:
        """Raise one expected terminal failure."""
        assert claimed.id == operation.id
        raise failure

    monkeypatch.setattr(operation_worker.organizations, "reconcile", AsyncMock(side_effect=failing_handler))

    # Act
    await operation_worker.execute(operation)

    # Assert the committed outcome, including no successor work.
    [persisted] = await fetch_operations()
    assert persisted.id == operation.id
    assert persisted.status == OperationStatus.failed
    assert persisted.failed == expected_reason
    assert persisted.finished_at is not None
    assert persisted.lease_expires_at is None
    if not isinstance(failure, HTTPException):
        assert str(failure) not in caplog.text
        assert str(operation.id) in caplog.text
        assert __file__ in caplog.text
        assert "in failing_handler" in caplog.text


async def test_execute_fails_operation_when_handler_times_out(monkeypatch: pytest.MonkeyPatch, operation: Operation) -> None:
    """Cancel a stalled handler and persist its terminal timeout failure."""
    # Arrange
    cancelled = asyncio.Event()
    monkeypatch.setattr(operation_worker, "OPERATION_TIMEOUT_SECONDS", 0.01)

    async def stalled_handler(claimed: Operation) -> None:
        """Wait for the worker deadline to interrupt a real pending handler."""
        assert claimed.id == operation.id
        try:
            await asyncio.Event().wait()
        finally:
            cancelled.set()

    monkeypatch.setattr(operation_worker.organizations, "reconcile", stalled_handler)

    # Act
    async with asyncio.timeout(1):
        await operation_worker.execute(operation)

    # Assert
    assert cancelled.is_set()

    # Verify timeout committed a failure and cleared the lease without queuing work.
    [persisted] = await fetch_operations()
    assert persisted.id == operation.id
    assert persisted.status == OperationStatus.failed
    assert persisted.failed == "Operation timed out after 0.01 seconds"
    assert persisted.finished_at is not None
    assert persisted.lease_expires_at is None


async def test_execute_releases_operation_when_handler_is_cancelled(monkeypatch: pytest.MonkeyPatch, operation: Operation) -> None:
    """Cancel unfinished handler work and release its Operation before shutdown propagates."""
    # Arrange
    handler_started = asyncio.Event()
    handler_release = asyncio.Event()
    handler_finished = asyncio.Event()

    async def cancelled_handler(claimed: Operation) -> None:
        """Keep real handler work suspended until its worker is externally cancelled."""
        assert claimed.id == operation.id
        handler_started.set()
        try:
            await handler_release.wait()
        finally:
            handler_finished.set()

    monkeypatch.setattr(operation_worker.organizations, "reconcile", cancelled_handler)

    # Act
    execution = asyncio.create_task(operation_worker.execute(operation))
    try:
        await asyncio.wait_for(handler_started.wait(), timeout=3)
        assert not handler_finished.is_set()
        execution.cancel()

        # Assert cancellation and handler cleanup before any test teardown releases the handler.
        with pytest.raises(asyncio.CancelledError):
            await asyncio.wait_for(asyncio.shield(execution), timeout=3)
        assert handler_finished.is_set()
    finally:
        # Release and reap even a handler incorrectly shielded from worker cancellation.
        handler_release.set()
        execution.cancel()
        async with asyncio.timeout(3):
            await asyncio.gather(execution, return_exceptions=True)
            if handler_started.is_set():
                await handler_finished.wait()

    # Verify shutdown committed only a lease release, not a terminal outcome or successor.
    [persisted] = await fetch_operations()
    assert persisted.id == operation.id
    assert persisted.status == OperationStatus.scheduled
    assert persisted.finished_at is None
    assert persisted.failed is None
    assert persisted.lease_expires_at is None


@pytest.mark.parametrize(
    "lease_expires_at",
    [pytest.param(None, id="missing"), pytest.param(datetime(2020, 1, 1, tzinfo=UTC), id="expired")],
)
async def test_execute_rejects_operation_without_a_live_worker_lease(lease_expires_at: datetime | None) -> None:
    """Reject Operations with missing or expired leases before reaching a handler."""
    # Arrange
    operation = Operation(
        kind=OperationKind.organization_create,
        target_id=UUID("22222222-2222-2222-2222-222222222222"),
        lease_expires_at=lease_expires_at,
    )

    # Act and assert
    with pytest.raises(ValueError, match="Operation must be claimed before execution"):
        await operation_worker.execute(operation)


async def test_execute_rejects_lost_terminal_operation_lock(monkeypatch: pytest.MonkeyPatch, operation: Operation) -> None:
    """Reject a terminal outcome that could not release the claimed operation lock."""

    # Arrange
    async def complete_handler(claimed: Operation) -> None:
        """Complete successfully after another transaction releases the worker lease."""
        assert claimed.id == operation.id

        # Commit the lost lease before the worker attempts its real terminal transition.
        async with operation_worker.session_scope() as session:
            assert await operation_worker.operations.release(session, operation) is True
            await session.commit()

    monkeypatch.setattr(operation_worker.organizations, "reconcile", complete_handler)

    # Act and assert
    with pytest.raises(RuntimeError) as exc_info:
        await operation_worker.execute(operation)
    assert str(exc_info.value) == f"Operation '{operation.id}' lock was lost"

    # Verify the lost lock left only the unfinished, unleased Operation available to retry.
    [persisted] = await fetch_operations()
    assert persisted.id == operation.id
    assert persisted.status == OperationStatus.scheduled
    assert persisted.finished_at is None
    assert persisted.lease_expires_at is None
    assert persisted.failed is None


async def test_administrator_retries_connection_failure_but_propagates_defects(monkeypatch: pytest.MonkeyPatch) -> None:
    """Retry unavailable connections without masking unexpected reconciliation errors."""
    # Arrange
    sessions = MagicMock(side_effect=[ConnectionRefusedError, TypeError("invalid session")])
    monkeypatch.setattr(operation_worker, "session_scope", sessions)
    monkeypatch.setattr(operation_worker, "asyncio", SimpleNamespace(sleep=AsyncMock(side_effect=[None])))

    # Act and assert
    with pytest.raises(TypeError, match="invalid session"):
        await operation_worker.run_administrator_reconciler()


@pytest.mark.usefixtures("reset_db")
async def test_scheduler_isolates_unexpected_handler_failures(monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture) -> None:
    """Fail one claim without leaking provider details or blocking the next claim."""
    # Arrange
    await queue_operation(target_id=UUID(int=1))
    await queue_operation(target_id=UUID(int=2))
    failure = TypeError("private provider diagnostic")
    handler = AsyncMock(side_effect=[failure, asyncio.CancelledError()])
    monkeypatch.setattr(operation_worker.organizations, "reconcile", handler)

    # Act
    async with asyncio.timeout(3):
        with pytest.raises(asyncio.CancelledError):
            await operation_worker.run_operation_scheduler()

    # Assert
    operations = await fetch_operations()
    assert {item.status for item in operations} == {OperationStatus.failed, OperationStatus.scheduled}
    assert all(item.lease_expires_at is None for item in operations)
    failed = next(item for item in operations if item.status == OperationStatus.failed)
    assert failed.failed == "Operation failed"
    assert str(failed.id) in caplog.text
    assert str(failure) not in caplog.text


SCHEDULER_FAILURES = [
    pytest.param(RuntimeError("database unavailable"), None, id="polling"),
    pytest.param(None, RuntimeError("provider unavailable"), id="execution"),
]


# Polling and execution failures must not stop the scheduler permanently.
@pytest.mark.parametrize(("polling_failure", "execution_failure"), SCHEDULER_FAILURES)
async def test_scheduler_recovers_from_worker_failures(
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
    polling_failure: RuntimeError | None,
    execution_failure: RuntimeError | None,
) -> None:
    """Continue polling after claim and execution failures."""
    # Arrange
    operation = leased_operation()
    claims = iter((polling_failure, operation, None) if polling_failure is not None else (operation, None))
    executed: list[Operation] = []
    idle = asyncio.Event()

    def claim(_session: AsyncSession) -> Operation | None:
        """Raise once when configured, then return queued Operations.

        Returns:
            The next configured operation, or None when the controlled queue is empty.

        """
        result = next(claims)
        if isinstance(result, Exception):
            raise result
        if result is None:
            idle.set()
        return result

    def execute(claimed: Operation) -> None:
        """Record dispatched Operations before simulating an execution failure."""
        executed.append(claimed)
        if execution_failure is not None:
            raise execution_failure

    # Yield for recovery and cancellation without waiting through the real retry delay.
    async def sleep(_delay: float) -> None:
        """Suspend the scheduler without waiting for its retry interval."""
        await asyncio.sleep(0)

    # Replace only the scheduler module's timer boundary, not the shared asyncio module.
    monkeypatch.setattr(operation_worker, "asyncio", SimpleNamespace(sleep=sleep))
    monkeypatch.setattr(operation_worker.operations, "claim", AsyncMock(side_effect=claim))
    monkeypatch.setattr(operation_worker, "execute", AsyncMock(side_effect=execute))

    # Act
    scheduler = asyncio.create_task(operation_worker.run_operation_scheduler())
    try:
        async with asyncio.timeout(3):
            await idle.wait()
    finally:
        # Always stop and await the worker, even when recovery never reaches idle.
        scheduler.cancel()
        async with asyncio.timeout(1):
            with pytest.raises(asyncio.CancelledError):
                await scheduler

    # Assert
    assert executed == [operation]
    assert "Operation scheduler failed (RuntimeError); retrying" in caplog.text
    assert "database unavailable" not in caplog.text
    assert "provider unavailable" not in caplog.text
