import json
import pytest
import stripe
import asyncio
import pytest_asyncio
from uuid import UUID, uuid4
from fastapi import HTTPException
from datetime import UTC, datetime, timedelta
from pydantic import ValidationError
from factories import create_compute, claim_operation, create_solution, queue_operation, create_organization
from urllib.parse import parse_qs, urlsplit
from unittest.mock import AsyncMock
from src.operations import solutions
from src.operations import organizations as organization_operations
from tests.conftest import DatabasePostgres, StorageKubernetes, kubernetes_client, reject_provider_construction
from collections.abc import Sequence
from src.environments import env
from src.models.statuses import Status
from src.database.session import session_scope
from src.database.services import operations, organizations
from src.models.organizations import DatabaseState, OrganizationUsageUpdate
from src.database.models.users import User
from src.database.models.solutions import Revision, Solution
from src.database.models.operations import Operation
from src.database.models.registries import RegistryConnection
from src.database.models.organizations import Organization, OrganizationActivity

pytestmark = pytest.mark.usefixtures("reset_db")


@pytest.mark.usefixtures("database_runtime")
async def test_reconcile_prepares_providers_namespace_and_publishes_organization(
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Reconcile every Organization boundary before publishing the Organization."""
    # Arrange an unpublished Organization with ready immutable infrastructure.
    organization = await create_organization(users[0])
    allocation = OrganizationUsageUpdate.model_validate(organization, from_attributes=True)
    await queue_operation(target_id=organization.id, allocation=allocation.model_dump())
    operation = await claim_operation()
    assert operation is not None

    # Observe cleanup ordering at external infrastructure boundaries.
    calls: list[str] = []

    def wait_ready(_client: object, organization_id: UUID) -> None:
        """Record readiness before provisioning and after capacity reconciliation."""
        assert organization_id == organization.id
        calls.append("ready")

    class Database(DatabasePostgres):
        @staticmethod
        async def prepare_organization_database(organization: UUID) -> None:
            """Record database preparation."""
            calls.append("database")
            async with session_scope() as session:
                assert await session.get(OrganizationActivity, organization) is not None

    class Storage(StorageKubernetes):
        async def apply(self, organization: UUID, *, quota_bytes: int) -> None:
            """Record bucket creation."""
            assert quota_bytes == allocation.storage_bytes
            calls.append("storage")
            async with session_scope() as session:
                assert await session.get(OrganizationActivity, organization) is not None
                current = await session.get(Organization, organization)
                assert current is not None
                assert current.database_state == DatabaseState.available
            await super().apply(organization, quota_bytes=quota_bytes)

    def apply(_client: object, organization_id: UUID, *, cpu_millicores: int, ram_bytes: int) -> None:
        """Record namespace reconciliation."""
        assert organization_id == organization.id
        assert cpu_millicores == organization.compute_cpu_millicores
        assert ram_bytes == organization.compute_ram_bytes
        calls.append("namespace")

    def resize(_client: object, organization_id: UUID, *, storage_bytes: int, cpu_millicores: int, ram_bytes: int) -> None:
        """Record database capacity reconciliation."""
        assert organization_id == organization.id
        assert storage_bytes == allocation.database_storage_bytes
        assert cpu_millicores == allocation.database_cpu_millicores
        assert ram_bytes == allocation.database_ram_bytes
        calls.append("resize")

    def synchronize(_client: object, organization_id: UUID) -> None:
        """Record pull-secret reconciliation at the external-system boundary."""
        assert organization_id == organization.id
        calls.append("registries")

    monkeypatch.setattr(organization_operations.database_resources.postgres, "Postgres", Database)
    monkeypatch.setattr(organization_operations.database_resources, "wait_ready", AsyncMock(side_effect=wait_ready))
    monkeypatch.setattr(organization_operations.database_resources, "resize", AsyncMock(side_effect=resize))
    monkeypatch.setattr(organization_operations.client, "api", AsyncMock(return_value=kubernetes_client()))
    monkeypatch.setattr(organization_operations, "Storage", Storage)
    monkeypatch.setattr(organization_operations.organizations, "apply", AsyncMock(side_effect=apply))
    monkeypatch.setattr(organization_operations.registries, "synchronize", AsyncMock(side_effect=synchronize))

    # Reconcile and inspect the published state.
    await organization_operations.reconcile(operation)
    async with session_scope() as session:
        refreshed = await session.get(Organization, organization.id)
        assert await session.get(OrganizationActivity, organization.id) is None

    # Every boundary completes before status publication.
    assert calls == ["ready", "database", "namespace", "storage", "resize", "ready", "registries"]
    assert refreshed is not None
    assert refreshed.status == Status.running
    assert refreshed.provisioned_at is not None
    assert OrganizationUsageUpdate.model_validate(refreshed, from_attributes=True) == allocation


@pytest.mark.usefixtures("database_runtime")
async def test_reconcile_available_database_requires_readiness_before_provider_work(
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Keep published availability and capacity when the existing database is unready."""
    # Arrange
    organization = await create_organization(users[0])
    async with session_scope() as session:
        current = await session.get(Organization, organization.id)
        assert current is not None
        current.database_state = DatabaseState.available
        current.status = Status.running
        current.provisioned_at = datetime.now(UTC)
        await session.commit()
    allocation = OrganizationUsageUpdate.model_validate(organization, from_attributes=True)
    allocation.compute_cpu_millicores += 1000
    await queue_operation(target_id=organization.id, allocation=allocation.model_dump())
    operation = await claim_operation()
    assert operation is not None

    def wait_ready(_client: object, organization_id: UUID) -> None:
        """Fail readiness for the previously published database.

        Raises:
            RuntimeError: Always, to model an unavailable previously published database.

        """
        assert organization_id == organization.id
        msg = "database is unready"
        raise RuntimeError(msg)

    monkeypatch.setattr(organization_operations.client, "api", AsyncMock(return_value=kubernetes_client()))
    monkeypatch.setattr(organization_operations.database_resources, "wait_ready", AsyncMock(side_effect=wait_ready))
    reject_provider_construction(
        monkeypatch,
        (organization_operations.database_resources.postgres, "Postgres"),
        (organization_operations.organizations, "apply"),
        (organization_operations, "Storage"),
        (organization_operations.database_resources, "resize"),
        (organization_operations.registries, "synchronize"),
    )

    # Act
    with pytest.raises(RuntimeError, match="database is unready"):
        await organization_operations.reconcile(operation)

    # Assert
    async with session_scope() as session:
        current = await session.get(Organization, organization.id)
        assert current is not None
        assert current.database_state == DatabaseState.available
        assert current.status == Status.running
        assert current.compute_cpu_millicores == organization.compute_cpu_millicores
        assert current.provisioned_at is not None
        assert await session.get(OrganizationActivity, organization.id) is None


@pytest.mark.usefixtures("database_runtime")
async def test_reconcile_rolls_back_publication_when_storage_fails(users: tuple[User, User, User], monkeypatch: pytest.MonkeyPatch) -> None:
    """Keep an Organization unpublished when its storage boundary fails."""
    # Arrange
    organization = await create_organization(users[0])
    allocation = OrganizationUsageUpdate.model_validate(organization, from_attributes=True)
    allocation.compute_cpu_millicores += 1000
    await queue_operation(target_id=organization.id, allocation=allocation.model_dump())
    operation = await claim_operation()
    assert operation is not None
    async with session_scope() as session:
        previous = await session.get(Organization, organization.id)
        assert previous is not None
        previous.provisioned_at = datetime.now(UTC)
        await session.commit()

    class Storage(StorageKubernetes):
        @staticmethod
        async def apply(*_args: object, **_kwargs: object) -> None:
            """Fail bucket creation.

            Raises:
                RuntimeError: Always, to interrupt Organization bucket provisioning.

            """
            msg = "storage failed"
            raise RuntimeError(msg)

    monkeypatch.setattr(organization_operations.client, "api", AsyncMock(return_value=kubernetes_client()))
    monkeypatch.setattr(organization_operations, "Storage", Storage)

    # Act and assert
    with pytest.raises(RuntimeError, match="storage failed"):
        await organization_operations.reconcile(operation)
    async with session_scope() as session:
        refreshed = await session.get(Organization, organization.id)
        assert await session.get(OrganizationActivity, organization.id) is None
    assert refreshed is not None
    assert refreshed.database_state == DatabaseState.available
    assert refreshed.status == Status.creating
    assert refreshed.compute_cpu_millicores == organization.compute_cpu_millicores
    assert refreshed.compute_ram_bytes == organization.compute_ram_bytes
    assert refreshed.storage_bytes == organization.storage_bytes
    assert refreshed.provisioned_at is not None


@pytest.mark.usefixtures("database_runtime")
async def test_reconcile_does_not_publish_over_newer_desired_allocation(
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Leave a newer allocation pending rather than publishing stale provider results."""
    # Arrange
    organization = await create_organization(users[0])
    allocation = OrganizationUsageUpdate.model_validate(organization, from_attributes=True)
    await queue_operation(target_id=organization.id, allocation=allocation.model_dump())
    operation = await claim_operation()
    assert operation is not None

    async def boundary(_client: object, organization_id: UUID, *, cpu_millicores: int, ram_bytes: int) -> None:
        """Persist a competing allocation while Kubernetes work is in flight."""
        assert cpu_millicores > 0
        assert ram_bytes > 0
        async with session_scope() as session:
            current = await session.get(Organization, organization_id)
            assert current is not None
            newer = allocation.model_copy(update={"compute_cpu_millicores": allocation.compute_cpu_millicores + 1000})
            await operations.enqueue(session, kind=operation.kind, target_id=organization_id, allocation=newer.model_dump())
            await session.commit()

    async def synchronize(_client: object, _organization_id: UUID) -> None:
        """Accept the external registry synchronization."""

    monkeypatch.setattr(organization_operations.client, "api", AsyncMock(return_value=kubernetes_client()))
    monkeypatch.setattr(organization_operations, "Storage", StorageKubernetes)
    monkeypatch.setattr(organization_operations.organizations, "apply", boundary)
    monkeypatch.setattr(organization_operations.registries, "synchronize", synchronize)

    # Act
    await organization_operations.reconcile(operation)

    # Assert
    async with session_scope() as session:
        current = await session.get(Organization, organization.id)
        assert current is not None
        assert current.compute_cpu_millicores == organization.compute_cpu_millicores
        assert current.status == Status.creating
        assert current.provisioned_at is None


async def test_reconcile_skips_missing_organization_without_constructing_providers(monkeypatch: pytest.MonkeyPatch) -> None:
    """Treat a missing Organization as an already completed reconciliation target."""
    # Arrange
    reject_provider_construction(
        monkeypatch,
        (organization_operations.database_resources.postgres, "Postgres"),
        (organization_operations.client, "api"),
    )

    # Act and assert
    await queue_operation(target_id=uuid4())
    operation = await claim_operation()
    assert operation is not None
    await organization_operations.reconcile(operation)


async def test_reconcile_validates_stored_allocation_before_provider_work(
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Reject corrupt durable payloads instead of applying unvalidated capacities."""
    # Arrange
    organization = await create_organization(users[0])
    await queue_operation(target_id=organization.id, allocation={"storage_bytes": -1})
    operation = await claim_operation()
    assert operation is not None
    reject_provider_construction(
        monkeypatch,
        (organization_operations.database_resources.postgres, "Postgres"),
        (organization_operations.client, "api"),
    )

    # Act and assert
    with pytest.raises(ValidationError):
        await organization_operations.reconcile(operation)


async def test_reconcile_skips_deleted_organization_without_constructing_providers(
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Avoid provider work after an Organization has been tombstoned."""
    # Arrange
    organization = await create_organization(users[0])
    await queue_operation(target_id=organization.id)
    operation = await claim_operation()
    assert operation is not None
    async with session_scope() as session:
        persisted = await session.get(Organization, organization.id)
        assert persisted is not None
        persisted.deleted_at = datetime.now(UTC)
        await session.commit()
    reject_provider_construction(
        monkeypatch,
        (organization_operations.database_resources.postgres, "Postgres"),
        (organization_operations.client, "api"),
    )

    # Act and assert
    await organization_operations.reconcile(operation)


@pytest.mark.usefixtures("database_runtime")
async def test_reconcile_generic_request_does_not_publish_pending_allocation(
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Keep a distinct allocation pending after generic infrastructure reconciliation."""
    # Arrange
    organization = await create_organization(users[0])
    await queue_operation(target_id=organization.id)
    generic = await claim_operation()
    assert generic is not None
    desired = OrganizationUsageUpdate.model_validate(organization, from_attributes=True)
    desired.compute_cpu_millicores += 1000
    pending = await queue_operation(target_id=organization.id, allocation=desired.model_dump())

    async def synchronize(_client: object, _organization_id: UUID) -> None:
        """Accept external registry synchronization."""

    monkeypatch.setattr(organization_operations.client, "api", AsyncMock(return_value=kubernetes_client()))
    monkeypatch.setattr(organization_operations, "Storage", StorageKubernetes)
    monkeypatch.setattr(organization_operations.registries, "synchronize", synchronize)

    # Act
    await organization_operations.reconcile(generic)
    async with session_scope() as session:
        await operations.fail(session, generic, "Registry synchronization failed")
        await session.commit()

    # Assert
    async with session_scope() as session:
        current = await session.get(Organization, organization.id)
        retained = await session.get(Operation, pending.id)
        assert current is not None
        assert retained is not None
        assert current.status == Status.creating
        assert current.provisioned_at is None
        assert current.compute_cpu_millicores == organization.compute_cpu_millicores
        assert retained.allocation == desired.model_dump()
        assert retained.finished_at is None


@pytest.mark.usefixtures("database_runtime")
async def test_reconcile_rejects_reclaimed_operation_before_publication(
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Never publish capacity after another worker replaces the operation lease."""
    # Arrange
    organization = await create_organization(users[0])
    desired = OrganizationUsageUpdate.model_validate(organization, from_attributes=True)
    desired.compute_cpu_millicores += 1000
    await queue_operation(target_id=organization.id, allocation=desired.model_dump())
    operation = await claim_operation()
    assert operation is not None

    async def synchronize(_client: object, _organization_id: UUID) -> None:
        """Replace ownership after provider changes and before publication."""
        async with session_scope() as session:
            current = await session.get(Operation, operation.id)
            assert current is not None
            current.lease_expires_at = datetime.now(UTC) + timedelta(hours=1)
            await session.commit()

    monkeypatch.setattr(organization_operations.client, "api", AsyncMock(return_value=kubernetes_client()))
    monkeypatch.setattr(organization_operations, "Storage", StorageKubernetes)
    monkeypatch.setattr(organization_operations.registries, "synchronize", synchronize)

    # Act
    with pytest.raises(RuntimeError, match="Operation lease was lost"):
        await organization_operations.reconcile(operation)

    # Assert
    async with session_scope() as session:
        current = await session.get(Organization, organization.id)
        assert current is not None
        assert current.compute_cpu_millicores == organization.compute_cpu_millicores
        assert current.provisioned_at is None
        assert current.status == Status.creating
        assert not await operations.complete(session, operation)
        assert not await operations.fail(session, operation, "Stale worker")
        assert not await operations.release(session, operation)


@pytest.mark.usefixtures("database_runtime")
async def test_reconcile_resumes_frozen_allocation_after_partial_failure(
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Retry persisted desired pools without changing the last confirmed allocation early."""
    # Arrange
    organization = await create_organization(users[0])
    desired = OrganizationUsageUpdate.model_validate(organization, from_attributes=True)
    desired.compute_cpu_millicores += 1000
    desired.storage_bytes += 1000
    await queue_operation(target_id=organization.id, allocation=desired.model_dump())
    operation = await claim_operation()
    assert operation is not None
    observed: list[int] = []

    class Storage(StorageKubernetes):
        async def apply(self, organization: UUID, *, quota_bytes: int) -> None:
            """Fail the first file update after compute capacity has changed.

            Raises:
                OSError: On the first storage update after the compute allocation changes.

            """
            observed.append(quota_bytes)
            if len(observed) == 1:
                msg = "Storage temporarily unavailable"
                raise OSError(msg)
            await super().apply(organization, quota_bytes=quota_bytes)

    async def synchronize(_client: object, _organization_id: UUID) -> None:
        """Accept external registry synchronization."""

    monkeypatch.setattr(organization_operations.client, "api", AsyncMock(return_value=kubernetes_client()))
    monkeypatch.setattr(organization_operations, "Storage", Storage)
    monkeypatch.setattr(organization_operations.registries, "synchronize", synchronize)

    # Act
    with pytest.raises(OSError, match="Storage temporarily unavailable"):
        await organization_operations.reconcile(operation)
    async with session_scope() as session:
        current = await session.get(Organization, organization.id)
        assert current is not None
        assert current.compute_cpu_millicores == organization.compute_cpu_millicores
        assert current.storage_bytes == organization.storage_bytes
        assert await operations.release(session, operation)
        await session.commit()
    resumed = await claim_operation()
    assert resumed is not None
    await organization_operations.reconcile(resumed)

    # Assert
    assert resumed.id == operation.id
    assert observed == [desired.storage_bytes, desired.storage_bytes]
    async with session_scope() as session:
        current = await session.get(Organization, organization.id)
        retained = await session.get(Operation, operation.id)
        assert current is not None
        assert retained is not None
        assert OrganizationUsageUpdate.model_validate(current, from_attributes=True) == desired
        assert current.status == Status.running
        assert current.provisioned_at is not None
        assert retained.allocation == desired.model_dump()


async def test_delete_rejects_active_organization_without_external_cleanup(
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Reject cleanup for an active Organization before constructing providers."""
    # Arrange
    organization = await create_organization(users[0])
    reject_provider_construction(
        monkeypatch,
        (organization_operations.database_resources.postgres, "Postgres"),
        (organization_operations.client, "api"),
    )

    # Act and assert
    with pytest.raises(HTTPException, match="Active Organizations cannot be deleted by lifecycle cleanup"):
        await organization_operations.delete(organization.id)


async def test_delete_skips_missing_organization_without_external_cleanup(monkeypatch: pytest.MonkeyPatch) -> None:
    """Treat a missing Organization tombstone as completed cleanup."""
    # Arrange
    reject_provider_construction(
        monkeypatch,
        (organization_operations.database_resources.postgres, "Postgres"),
        (organization_operations.client, "api"),
    )

    # Act and assert
    assert await organization_operations.delete(uuid4()) is None


async def test_delete_stops_when_namespace_deletion_fails(users: tuple[User, User, User], monkeypatch: pytest.MonkeyPatch) -> None:
    """Keep provider data intact when Kubernetes namespace deletion fails."""
    # Arrange a tombstoned Organization whose namespace cannot terminate.
    organization = await create_organization(users[0])
    async with session_scope() as session:
        row = await session.get(Organization, organization.id)
        assert row is not None

        # Persist a tombstone before invoking lifecycle cleanup.
        row.deleted_at = datetime.now(UTC)

        # Commit deletion eligibility before observing external cleanup calls.
        await session.commit()

    def delete(_client: object, name: str) -> None:
        """Fail namespace deletion before destructive provider cleanup.

        Raises:
            RuntimeError: Always, to block downstream destructive provider cleanup.

        """
        assert name == f"longlink-compute-{organization.id.hex}"
        msg = "namespace deletion failed"
        raise RuntimeError(msg)

    monkeypatch.setattr(organization_operations.client, "api", AsyncMock(return_value=kubernetes_client()))
    monkeypatch.setattr(organization_operations.namespace, "delete", AsyncMock(side_effect=delete))
    reject_provider_construction(monkeypatch, (organization_operations, "Storage"))

    # Namespace failure must prevent destructive provider cleanup.
    with pytest.raises(RuntimeError, match="namespace deletion failed"):
        await organization_operations.delete(organization.id)


@pytest_asyncio.fixture
async def sibling_solutions(users: tuple[User, User, User]) -> tuple[Solution, Solution]:
    """Create Solutions in separate Organizations on shared infrastructure.

    Returns:
        The cleanup target and its isolated sibling.

    """
    compute = await create_compute()
    organization = await create_organization(users[0], compute=compute)
    solution = await create_solution(organization)
    sibling_organization = await create_organization(users[1], name="sibling", compute=compute)
    sibling_solution = await create_solution(sibling_organization)
    return solution, sibling_solution


async def test_delete_tears_down_organization_boundaries_in_order(
    sibling_solutions: tuple[Solution, Solution],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Delete the namespace, database and roles, storage, then the Organization tombstone."""
    # Arrange
    solution, sibling_solution = sibling_solutions
    registries: list[RegistryConnection] = []
    revisions: list[Revision] = []
    async with session_scope() as session:
        for target in (solution, sibling_solution):
            registry = RegistryConnection(organization_id=target.organization_id, username="owner", credential="registry-token")
            session.add(registry)
            await session.flush()
            revision = Revision(
                solution_id=target.id,
                image="ghcr.io/owner/private@sha256:test",
                envs={},
                registry_connection_id=registry.id,
            )
            session.add(revision)
            await session.flush()
            current = await session.get(Solution, target.id)
            assert current is not None
            current.desired_revision_id = revision.id
            current.deployed_revision_id = revision.id
            registries.append(registry)
            revisions.append(revision)

        # Publish the deletion tombstone before starting external cleanup.
        row = await session.get(Organization, solution.organization_id)
        assert row is not None
        row.deleted_at = datetime.now(UTC)
        await session.commit()
    calls: list[str] = []

    class Storage:
        def __init__(self, *args: object) -> None:
            """Accept registry connection settings."""

        @staticmethod
        async def delete(organization_id: UUID, solutions: Sequence[UUID]) -> None:
            """Record Organization bucket and identity deletion."""
            assert organization_id == solution.organization_id
            assert list(solutions) == [solution.id]
            calls.append("bucket")

    def delete(_client: object, name: str) -> None:
        """Record compute and database namespace deletion."""
        if name == f"longlink-compute-{solution.organization_id.hex}":
            calls.append("namespace")
        else:
            assert name == f"longlink-database-{solution.organization_id.hex}"
            calls.append("database")

    monkeypatch.setattr(organization_operations.client, "api", AsyncMock(return_value=kubernetes_client()))
    monkeypatch.setattr(organization_operations, "Storage", Storage)
    monkeypatch.setattr(organization_operations.namespace, "delete", AsyncMock(side_effect=delete))

    # Complete cleanup and inspect irreversible resource deletion order.
    assert await organization_operations.delete(solution.organization_id) is None
    async with session_scope() as session:
        assert await session.get(Organization, solution.organization_id) is None
        assert await session.get(Solution, solution.id) is None
        assert await session.get(Revision, solution.desired_revision_id) is None
        assert await session.get(Revision, revisions[0].id) is None
        assert await session.get(RegistryConnection, registries[0].id) is None
        assert await session.get(Organization, sibling_solution.organization_id) is not None
        retained_solution = await session.get(Solution, sibling_solution.id)
        assert retained_solution is not None
        assert retained_solution.desired_revision_id == revisions[1].id
        assert retained_solution.deployed_revision_id == revisions[1].id
        assert await session.get(Revision, sibling_solution.desired_revision_id) is not None
        assert await session.get(Revision, revisions[1].id) is not None
        assert await session.get(RegistryConnection, registries[1].id) is not None
    assert calls == ["namespace", "database", "bucket"]


@pytest_asyncio.fixture
async def deleted_organization(users: tuple[User, User, User]) -> tuple[Organization, Solution]:
    """Persist an Organization deletion together with its Solution tombstone.

    Returns:
        The committed cleanup targets.

    """
    organization = await create_organization(users[0])
    solution = await create_solution(organization)
    async with session_scope() as session:
        tombstone = await organizations.soft_delete(session, organization.id, users[0])
        await session.commit()
    assert tombstone.deleted_at is not None
    return tombstone, solution


async def test_solution_cleanup_defers_to_deleted_organization(
    deleted_organization: tuple[Organization, Solution],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Leave the Solution tombstone and provider resources for Organization cleanup."""
    # Arrange
    organization, solution = deleted_organization
    reject_provider_construction(monkeypatch, (solutions.client, "api"))

    # Act
    await solutions.delete(solution.id)

    # Assert
    async with session_scope() as session:
        retained = await session.get(Solution, solution.id)
        assert retained is not None
        assert retained.deleted_at == organization.deleted_at


async def test_delete_retains_tombstones_and_releases_lease_after_storage_failure_then_retries(
    deleted_organization: tuple[Organization, Solution],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Retain committed cleanup targets after late failure and purge them on retry."""
    # Arrange
    organization, solution = deleted_organization
    calls: list[str] = []
    compute_namespace = f"longlink-compute-{organization.id.hex}"
    database_namespace = f"longlink-database-{organization.id.hex}"

    def delete_namespace(_client: object, name: str) -> None:
        """Accept repeat deletion of already-absent external namespaces."""
        assert name in {compute_namespace, database_namespace}
        calls.append(name)

    def delete_storage(organization_id: UUID, solutions: Sequence[UUID]) -> None:
        """Accept bucket cleanup once its external boundary recovers."""
        assert organization_id == organization.id
        assert list(solutions) == [solution.id]
        calls.append("storage")

    async def fail_storage(_self: object, organization_id: UUID, solutions: Sequence[UUID]) -> None:
        """Fail after namespace teardown under a real committed deletion lease.

        Raises:
            OSError: Always, to interrupt storage cleanup after namespace teardown.

        """
        assert organization_id == organization.id
        assert list(solutions) == [solution.id]
        assert calls == [compute_namespace, database_namespace]
        async with session_scope() as session:
            assert await session.get(OrganizationActivity, organization.id) is not None
        calls.append("storage failed")
        msg = "storage deletion unavailable"
        raise OSError(msg)

    monkeypatch.setattr(organization_operations.client, "api", AsyncMock(return_value=kubernetes_client()))
    monkeypatch.setattr(organization_operations.namespace, "delete", AsyncMock(side_effect=delete_namespace))
    monkeypatch.setattr(
        organization_operations.Storage,
        "delete",
        AsyncMock(side_effect=delete_storage),
    )

    # Act
    with monkeypatch.context() as provider:
        provider.setattr(organization_operations.Storage, "delete", fail_storage)
        with pytest.raises(OSError, match="storage deletion unavailable"):
            await organization_operations.delete(organization.id)

    # Assert committed tombstones survive, but the failed owner's activity does not.
    async with session_scope() as session:
        retained_organization = await session.get(Organization, organization.id)
        assert retained_organization is not None
        assert retained_organization.deleted_at == organization.deleted_at
        retained_solution = await session.get(Solution, solution.id)
        assert retained_solution is not None
        assert retained_solution.deleted_at == organization.deleted_at
        assert await session.get(OrganizationActivity, organization.id) is None
    assert calls == [compute_namespace, database_namespace, "storage failed"]

    # Act with the storage outage removed; bound retry admission to expose leaked leases.
    async with asyncio.timeout(5):
        await organization_operations.delete(organization.id)

    # Assert
    async with session_scope() as session:
        assert await session.get(Organization, organization.id) is None
        assert await session.get(Solution, solution.id) is None
        assert await session.get(OrganizationActivity, organization.id) is None
    assert calls == [compute_namespace, database_namespace, "storage failed", compute_namespace, database_namespace, "storage"]


async def test_delete_expires_only_open_checkouts_across_pages_before_namespaces(
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Drain every open customer checkout before destructive namespace cleanup."""
    # Arrange
    organization = await create_organization(users[0])
    async with session_scope() as session:
        tombstone = await organizations.soft_delete(session, organization.id, users[0])
        tombstone.stripe_customer_id = "cus_teardown"
        await session.commit()
    monkeypatch.setattr(env, "STRIPE_SECRET_KEY", "sk_test_teardown")
    monkeypatch.setattr(env, "STRIPE_WEBHOOK_SECRET", "whsec_teardown")
    queries: list[dict[str, list[str]]] = []
    calls: list[str] = []

    def request(
        method: str,
        url: str,
        _headers: object,
        _post_data: str | None = None,
    ) -> tuple[bytes, int, dict[str, str]]:
        """Return two fixed Stripe pages through the real SDK's HTTP boundary.

        Returns:
            The requested encoded Stripe page, status 200, and empty headers.

        Raises:
            AssertionError: If the application requests an unexpected Stripe page.

        """
        # Inspect SDK filtering and continuation instead of replacing its pagination.
        parsed = urlsplit(url)
        if method == "get" and parsed.path == "/v1/checkout/sessions":
            query = parse_qs(parsed.query)
            queries.append(query)
            if "starting_after" not in query:
                data = [
                    {"id": "cs_open_first", "object": "checkout.session", "status": "open"},
                    {"id": "cs_complete", "object": "checkout.session", "status": "complete"},
                ]
                has_more = True
            else:
                assert query["starting_after"] == ["cs_complete"]
                data = [
                    {"id": "cs_open_second", "object": "checkout.session", "status": "open"},
                    {"id": "cs_expired", "object": "checkout.session", "status": "expired"},
                ]
                has_more = False
            payload = {"object": "list", "data": data, "has_more": has_more, "url": parsed.path}

        # Reject expiration of closed sessions or unrelated provider requests.
        elif method == "post" and parsed.path in {
            "/v1/checkout/sessions/cs_open_first/expire",
            "/v1/checkout/sessions/cs_open_second/expire",
        }:
            checkout_id = parsed.path.split("/")[-2]
            calls.append(checkout_id)
            payload = {"id": checkout_id, "object": "checkout.session", "status": "expired"}
        else:
            msg = f"Unexpected Stripe request: {method} {url}"
            raise AssertionError(msg)
        return json.dumps(payload).encode(), 200, {}

    def delete_namespace(_client: object, name: str) -> None:
        """Record external namespace deletion after checkout expiration."""
        calls.append(name)

    def delete_storage(organization_id: UUID, solutions: Sequence[UUID]) -> None:
        """Accept external storage cleanup for the customer-backed Organization."""
        assert organization_id == organization.id
        assert list(solutions) == []
        calls.append("storage")

    monkeypatch.setattr(stripe.HTTPXClient, "request_async", AsyncMock(side_effect=request))
    monkeypatch.setattr(organization_operations.client, "api", AsyncMock(return_value=kubernetes_client()))
    monkeypatch.setattr(organization_operations.namespace, "delete", AsyncMock(side_effect=delete_namespace))
    monkeypatch.setattr(
        organization_operations.Storage,
        "delete",
        AsyncMock(side_effect=delete_storage),
    )

    # Act
    await organization_operations.delete(organization.id)

    # Assert
    assert queries == [
        {"customer": ["cus_teardown"], "limit": ["100"]},
        {"customer": ["cus_teardown"], "limit": ["100"], "starting_after": ["cs_complete"]},
    ]
    assert calls == [
        "cs_open_first",
        "cs_open_second",
        f"longlink-compute-{organization.id.hex}",
        f"longlink-database-{organization.id.hex}",
        "storage",
    ]
    async with session_scope() as session:
        assert await session.get(Organization, organization.id) is None
        assert await session.get(OrganizationActivity, organization.id) is None
