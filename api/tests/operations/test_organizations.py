import json
import pytest
import stripe
import asyncio
from kr8s import NotFoundError
from uuid import UUID, uuid4
from fastapi import HTTPException
from conftest import DatabasePostgres, StorageKubernetes, DatabaseKubernetes, reject_provider_construction
from datetime import UTC, datetime, timedelta
from pydantic import ValidationError
from factories import create_compute, claim_operation, create_solution, queue_operation, create_organization
from urllib.parse import parse_qs, urlsplit
from src.operations import registries
from src.operations import organizations as organization_operations
from collections.abc import Sequence, AsyncIterator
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


@pytest.fixture
def registry_namespace(monkeypatch: pytest.MonkeyPatch) -> None:
    """Provide an existing active Namespace at the Kubernetes boundary."""

    async def refresh(boundary: organization_operations.Namespace) -> None:
        """Return namespace readiness without contacting Kubernetes."""

        boundary.raw["status"] = {"phase": "Active"}

    monkeypatch.setattr(organization_operations.Namespace, "refresh", refresh)


@pytest.mark.usefixtures("registry_namespace")
async def test_registry_only_reconciliation_publishes_credentials_despite_provider_outages(
    users: tuple[User, User, User], monkeypatch: pytest.MonkeyPatch
) -> None:
    """Synchronize saved credentials without repairing failed database or storage infrastructure."""

    # Arrange a queued allocation-free request and failed unrelated providers.
    organization = await create_organization(users[0])
    connection = RegistryConnection(organization_id=organization.id, username="acme", credential="rotated-token")
    async with session_scope() as session:
        session.add(connection)
        await session.commit()
    await queue_operation(target_id=organization.id)
    operation = await claim_operation()
    assert operation is not None
    monkeypatch.setattr(organization_operations, "Kubernetes", DatabaseKubernetes)
    reject_provider_construction(
        monkeypatch,
        (organization_operations.database_resources, "wait_ready"),
        (organization_operations.database_resources, "apply"),
        (organization_operations.database_resources, "resize"),
        (organization_operations.database_resources.postgres, "Postgres"),
        (organization_operations.organizations, "apply"),
        (organization_operations, "Storage"),
    )
    applied: list[dict] = []

    async def apply(secret: registries.Secret) -> None:
        """Record real credential serialization at the external write boundary."""

        applied.append(secret.to_dict())

    async def listed(**_kwargs: object) -> AsyncIterator[registries.Secret]:
        """Return no stale registry secrets."""

        for secret in ():
            yield secret

    monkeypatch.setattr(registries, "apply", apply)
    monkeypatch.setattr(registries.Secret, "list", listed)

    # Act
    await organization_operations.reconcile(operation)

    # Assert secret publication does not falsely publish initial provisioning or repair database state.
    assert len(applied) == 1
    assert applied[0]["metadata"]["name"] == f"registry-{connection.id}"
    assert json.loads(applied[0]["stringData"][".dockerconfigjson"])["auths"]["ghcr.io"]["auth"] == "YWNtZTpyb3RhdGVkLXRva2Vu"
    async with session_scope() as session:
        current = await session.get(Organization, organization.id)
        assert current is not None
        assert current.status == Status.creating
        assert current.provisioned_at is None
        assert current.database_state == DatabaseState.failed
        assert current.compute_cpu_millicores == organization.compute_cpu_millicores
        assert await session.get(OrganizationActivity, organization.id) is None


@pytest.mark.parametrize("phase", [None, "Terminating"])
async def test_registry_only_reconciliation_requires_existing_active_namespace(
    users: tuple[User, User, User], monkeypatch: pytest.MonkeyPatch, phase: str | None
) -> None:
    """Fail registry work rather than recreating a missing or terminating tenant boundary."""

    # Arrange
    organization = await create_organization(users[0])
    await queue_operation(target_id=organization.id)
    operation = await claim_operation()
    assert operation is not None
    monkeypatch.setattr(organization_operations, "Kubernetes", DatabaseKubernetes)

    async def refresh(boundary: organization_operations.Namespace) -> None:
        """Expose the missing or deleting external Namespace."""

        if phase is None:
            raise NotFoundError("Namespace missing")
        boundary.raw["status"] = {"phase": phase}

    monkeypatch.setattr(organization_operations.Namespace, "refresh", refresh)
    reject_provider_construction(
        monkeypatch, (organization_operations.registries, "synchronize"), (organization_operations.organizations, "apply")
    )

    # Act
    with pytest.raises(NotFoundError if phase is None else RuntimeError, match="Namespace missing|namespace is not active"):
        await organization_operations.reconcile(operation)

    # Assert
    async with session_scope() as session:
        assert await session.get(OrganizationActivity, organization.id) is None
        current = await session.get(Organization, organization.id)
        assert current is not None
        assert current.provisioned_at is None


@pytest.mark.parametrize("change", ["deletion", "activity", "operation"])
async def test_registry_only_reconciliation_rejects_lost_ownership(
    users: tuple[User, User, User], monkeypatch: pytest.MonkeyPatch, change: str
) -> None:
    """Reject deletion and replacement leases without reporting synchronization as successful."""

    # Arrange
    organization = await create_organization(users[0])
    await queue_operation(target_id=organization.id)
    operation = await claim_operation()
    assert operation is not None
    monkeypatch.setattr(organization_operations, "Kubernetes", DatabaseKubernetes)

    async def refresh(boundary: organization_operations.Namespace) -> None:
        """Race namespace inspection with a persisted ownership transition."""

        boundary.raw["status"] = {"phase": "Active"}
        async with session_scope() as session:
            current = await session.get(Organization, organization.id)
            activity = await session.get(OrganizationActivity, organization.id)
            claimed = await session.get(Operation, operation.id)
            assert current is not None
            assert activity is not None
            assert claimed is not None
            if change == "deletion":
                current.deleted_at = datetime.now(UTC)
            elif change == "activity":
                activity.expires_at = datetime.now(UTC) + timedelta(hours=1)
            else:
                claimed.lease_expires_at = datetime.now(UTC) + timedelta(hours=1)
            await session.commit()

    monkeypatch.setattr(organization_operations.Namespace, "refresh", refresh)
    if change != "operation":
        reject_provider_construction(monkeypatch, (organization_operations.registries, "synchronize"))

    async def listed(**_kwargs: object) -> AsyncIterator[registries.Secret]:
        """Return no external secrets for the reclaimed operation."""

        for secret in ():
            yield secret

    monkeypatch.setattr(registries.Secret, "list", listed)

    # Act
    with pytest.raises(RuntimeError, match="lease was lost"):
        await organization_operations.reconcile(operation)

    # Assert
    async with session_scope() as session:
        current = await session.get(Organization, organization.id)
        assert current is not None
        assert current.provisioned_at is None


@pytest.mark.usefixtures("database_runtime")
async def test_reconcile_prepares_providers_namespace_and_publishes_organization(
    users: tuple[User, User, User], monkeypatch: pytest.MonkeyPatch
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

    async def wait_ready(_client: object, organization_id: UUID) -> None:
        """Record readiness before provisioning and after capacity reconciliation."""

        assert organization_id == organization.id
        calls.append("ready")

    class Database(DatabasePostgres):
        async def prepare_organization_database(self, _organization: UUID) -> None:
            """Record database preparation."""

            calls.append("database")
            async with session_scope() as session:
                assert await session.get(OrganizationActivity, _organization) is not None

    class Storage(StorageKubernetes):
        async def apply(self, organization: UUID, *, quota_bytes: int) -> None:
            """Record bucket creation."""

            calls.append("storage")
            async with session_scope() as session:
                assert await session.get(OrganizationActivity, organization) is not None
                current = await session.get(Organization, organization)
                assert current is not None
                assert current.database_state == DatabaseState.available
            await super().apply(organization, quota_bytes=quota_bytes)

    async def apply(_client: object, organization_id: UUID, *, cpu_millicores: int, ram_bytes: int) -> None:
        """Record namespace reconciliation."""

        assert organization_id == organization.id
        assert cpu_millicores == organization.compute_cpu_millicores
        assert ram_bytes == organization.compute_ram_bytes
        calls.append("namespace")

    async def synchronize(_client: object, organization_id: UUID) -> None:
        """Record pull-secret reconciliation at the external-system boundary."""

        assert organization_id == organization.id
        calls.append("registries")

    monkeypatch.setattr(organization_operations.database_resources.postgres, "Postgres", Database)
    monkeypatch.setattr(organization_operations.database_resources, "wait_ready", wait_ready)
    monkeypatch.setattr(organization_operations, "Kubernetes", DatabaseKubernetes)
    monkeypatch.setattr(organization_operations, "Storage", Storage)
    monkeypatch.setattr(organization_operations.organizations, "apply", apply)
    monkeypatch.setattr(organization_operations.registries, "synchronize", synchronize)

    # Reconcile and inspect the published state.
    await organization_operations.reconcile(operation)
    async with session_scope() as session:
        refreshed = await session.get(Organization, organization.id)
        assert await session.get(OrganizationActivity, organization.id) is None

    # Every boundary completes before status publication.
    assert calls == ["ready", "database", "namespace", "storage", "ready", "registries"]
    assert refreshed is not None
    assert refreshed.status == Status.running
    assert refreshed.provisioned_at is not None
    assert OrganizationUsageUpdate.model_validate(refreshed, from_attributes=True) == allocation


@pytest.mark.usefixtures("database_runtime")
async def test_reconcile_available_database_requires_readiness_before_provider_work(
    users: tuple[User, User, User], monkeypatch: pytest.MonkeyPatch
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

    async def wait_ready(_client: object, organization_id: UUID) -> None:
        """Fail readiness for the previously published database."""

        assert organization_id == organization.id
        raise RuntimeError("database is unready")

    monkeypatch.setattr(organization_operations, "Kubernetes", DatabaseKubernetes)
    monkeypatch.setattr(organization_operations.database_resources, "wait_ready", wait_ready)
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
        async def apply(self, _organization: UUID, **_kwargs: object) -> None:
            """Fail bucket creation."""

            raise RuntimeError("storage failed")

    monkeypatch.setattr(organization_operations, "Kubernetes", DatabaseKubernetes)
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
    users: tuple[User, User, User], monkeypatch: pytest.MonkeyPatch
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

    monkeypatch.setattr(organization_operations, "Kubernetes", DatabaseKubernetes)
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


@pytest.mark.usefixtures("database_runtime")
async def test_reconcile_applies_independent_pools_without_quota_transfers(
    users: tuple[User, User, User], monkeypatch: pytest.MonkeyPatch
) -> None:
    """Apply app, file, and database capacity without cross-pool deductions."""

    # Arrange
    organization = await create_organization(users[0])
    allocation = OrganizationUsageUpdate.model_validate(organization, from_attributes=True)
    await queue_operation(target_id=organization.id, allocation=allocation.model_dump())
    operation = await claim_operation()
    assert operation is not None
    events: list[tuple[str, int, int]] = []

    async def boundary(_client: object, _organization: UUID, *, cpu_millicores: int, ram_bytes: int) -> None:
        """Record the staged and final namespace admission."""

        events.append(("apps", cpu_millicores, ram_bytes))

    async def resize(_client: object, _organization: UUID, *, storage_bytes: int, cpu_millicores: int, ram_bytes: int) -> None:
        """Record the live DB resize."""

        assert storage_bytes == organization.database_storage_bytes
        events.append(("database", cpu_millicores, ram_bytes))

    class Storage(StorageKubernetes):
        async def apply(self, _organization: UUID, *, quota_bytes: int) -> None:
            """Record releasing file capacity before growing the DB disk."""

            assert quota_bytes == organization.storage_bytes
            events.append(("files", quota_bytes, 0))

    async def synchronize(_client: object, _organization: UUID) -> None:
        """Accept external registry synchronization."""

    monkeypatch.setattr(organization_operations, "Kubernetes", DatabaseKubernetes)
    monkeypatch.setattr(organization_operations, "Storage", Storage)
    monkeypatch.setattr(organization_operations.organizations, "apply", boundary)
    monkeypatch.setattr(organization_operations.database_resources, "resize", resize)
    monkeypatch.setattr(organization_operations.registries, "synchronize", synchronize)

    # Act
    await organization_operations.reconcile(operation)

    # Assert
    assert [event[0] for event in events] == ["apps", "files", "database"]
    assert events[0][1:] == (organization.compute_cpu_millicores, organization.compute_ram_bytes)
    assert events[2][1:] == (organization.database_cpu_millicores, organization.database_ram_bytes)


async def test_reconcile_skips_missing_organization_without_constructing_providers(monkeypatch: pytest.MonkeyPatch) -> None:
    """Treat a missing Organization as an already completed reconciliation target."""

    # Arrange
    reject_provider_construction(
        monkeypatch, (organization_operations.database_resources.postgres, "Postgres"), (organization_operations, "Kubernetes")
    )

    # Act and assert
    await queue_operation(target_id=uuid4())
    operation = await claim_operation()
    assert operation is not None
    await organization_operations.reconcile(operation)


async def test_reconcile_validates_stored_allocation_before_provider_work(
    users: tuple[User, User, User], monkeypatch: pytest.MonkeyPatch
) -> None:
    """Reject corrupt durable payloads instead of applying unvalidated capacities."""

    # Arrange
    organization = await create_organization(users[0])
    await queue_operation(target_id=organization.id, allocation={"storage_bytes": -1})
    operation = await claim_operation()
    assert operation is not None
    reject_provider_construction(
        monkeypatch, (organization_operations.database_resources.postgres, "Postgres"), (organization_operations, "Kubernetes")
    )

    # Act and assert
    with pytest.raises(ValidationError):
        await organization_operations.reconcile(operation)


async def test_reconcile_skips_deleted_organization_without_constructing_providers(
    users: tuple[User, User, User], monkeypatch: pytest.MonkeyPatch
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
        monkeypatch, (organization_operations.database_resources.postgres, "Postgres"), (organization_operations, "Kubernetes")
    )

    # Act and assert
    await organization_operations.reconcile(operation)


@pytest.mark.usefixtures("registry_namespace")
async def test_reconcile_generic_request_does_not_publish_pending_allocation(
    users: tuple[User, User, User], monkeypatch: pytest.MonkeyPatch
) -> None:
    """Keep a distinct allocation pending after registry-only reconciliation."""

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

    monkeypatch.setattr(organization_operations, "Kubernetes", DatabaseKubernetes)
    reject_provider_construction(monkeypatch, (organization_operations, "Storage"))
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
    users: tuple[User, User, User], monkeypatch: pytest.MonkeyPatch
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

    monkeypatch.setattr(organization_operations, "Kubernetes", DatabaseKubernetes)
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
    users: tuple[User, User, User], monkeypatch: pytest.MonkeyPatch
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
        async def apply(self, organization_id: UUID, *, quota_bytes: int) -> None:
            """Fail the first file update after compute capacity has changed."""

            observed.append(quota_bytes)
            if len(observed) == 1:
                raise OSError("Storage temporarily unavailable")
            await super().apply(organization_id, quota_bytes=quota_bytes)

    async def synchronize(_client: object, _organization_id: UUID) -> None:
        """Accept external registry synchronization."""

    monkeypatch.setattr(organization_operations, "Kubernetes", DatabaseKubernetes)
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
    users: tuple[User, User, User], monkeypatch: pytest.MonkeyPatch
) -> None:
    """Reject cleanup for an active Organization before constructing providers."""

    # Arrange
    organization = await create_organization(users[0])
    reject_provider_construction(
        monkeypatch, (organization_operations.database_resources.postgres, "Postgres"), (organization_operations, "Kubernetes")
    )

    # Act and assert
    with pytest.raises(HTTPException, match="Active Organizations cannot be deleted by lifecycle cleanup"):
        await organization_operations.delete(organization.id)


async def test_delete_skips_missing_organization_without_external_cleanup(monkeypatch: pytest.MonkeyPatch) -> None:
    """Treat a missing Organization tombstone as completed cleanup."""

    # Arrange
    reject_provider_construction(
        monkeypatch, (organization_operations.database_resources.postgres, "Postgres"), (organization_operations, "Kubernetes")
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

    async def delete(_client: object, name: str) -> None:
        """Fail namespace deletion before destructive provider cleanup."""

        assert name == f"longlink-compute-{organization.id.hex}"
        raise RuntimeError("namespace deletion failed")

    monkeypatch.setattr(organization_operations, "Kubernetes", DatabaseKubernetes)
    monkeypatch.setattr(organization_operations.utils, "delete_namespace", delete)
    reject_provider_construction(monkeypatch, (organization_operations, "Storage"))

    # Namespace failure must prevent destructive provider cleanup.
    with pytest.raises(RuntimeError, match="namespace deletion failed"):
        await organization_operations.delete(organization.id)


async def test_delete_tears_down_organization_boundaries_in_order(users: tuple[User, User, User], monkeypatch: pytest.MonkeyPatch) -> None:
    """Delete the namespace, database and roles, storage, then the Organization tombstone."""

    # Arrange a tombstoned Organization and an active sibling on the same infrastructure.
    compute = await create_compute()
    organization = await create_organization(users[0], compute=compute)
    solution = await create_solution(organization)
    sibling_organization = await create_organization(users[1], name="sibling", compute=compute)
    sibling_solution = await create_solution(sibling_organization)
    registries: list[RegistryConnection] = []
    revisions: list[Revision] = []
    async with session_scope() as session:
        for target in (solution, sibling_solution):
            registry = RegistryConnection(organization_id=target.organization_id, username="owner", credential="registry-token")
            session.add(registry)
            await session.flush()
            revision = Revision(
                solution_id=target.id, image="ghcr.io/owner/private@sha256:test", envs={}, registry_connection_id=registry.id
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
        row = await session.get(Organization, organization.id)
        assert row is not None
        row.deleted_at = datetime.now(UTC)
        await session.commit()
    calls: list[str] = []

    class Storage:
        def __init__(self, *args: object) -> None:
            """Accept registry connection settings."""

        async def delete(self, organization_id: UUID, solutions: Sequence[UUID]) -> None:
            """Record Organization bucket and identity deletion."""

            assert organization_id == organization.id
            assert list(solutions) == [solution.id]
            calls.append("bucket")

    async def delete(_client: object, name: str) -> None:
        """Record compute and database namespace deletion."""

        if name == f"longlink-compute-{organization.id.hex}":
            calls.append("namespace")
        else:
            assert name == f"longlink-database-{organization.id.hex}"
            calls.append("database")

    monkeypatch.setattr(organization_operations, "Kubernetes", DatabaseKubernetes)
    monkeypatch.setattr(organization_operations, "Storage", Storage)
    monkeypatch.setattr(organization_operations.utils, "delete_namespace", delete)

    # Complete cleanup and inspect irreversible resource deletion order.
    assert await organization_operations.delete(organization.id) is None
    async with session_scope() as session:
        assert await session.get(Organization, organization.id) is None
        assert await session.get(Solution, solution.id) is None
        assert await session.get(Revision, solution.desired_revision_id) is None
        assert await session.get(Revision, revisions[0].id) is None
        assert await session.get(RegistryConnection, registries[0].id) is None
        assert await session.get(Organization, sibling_organization.id) is not None
        retained_solution = await session.get(Solution, sibling_solution.id)
        assert retained_solution is not None
        assert retained_solution.desired_revision_id == revisions[1].id
        assert retained_solution.deployed_revision_id == revisions[1].id
        assert await session.get(Revision, sibling_solution.desired_revision_id) is not None
        assert await session.get(Revision, revisions[1].id) is not None
        assert await session.get(RegistryConnection, registries[1].id) is not None
    assert calls == ["namespace", "database", "bucket"]


async def test_delete_retains_tombstones_and_releases_lease_after_storage_failure_then_retries(
    users: tuple[User, User, User], monkeypatch: pytest.MonkeyPatch
) -> None:
    """Retain committed cleanup targets after late failure and purge them on retry."""

    # Arrange
    organization = await create_organization(users[0])
    solution = await create_solution(organization)
    async with session_scope() as session:
        tombstone = await organizations.soft_delete(session, organization.id, users[0])
        deleted_at = tombstone.deleted_at
        await session.commit()
    assert deleted_at is not None
    calls: list[str] = []
    compute_namespace = f"longlink-compute-{organization.id.hex}"
    database_namespace = f"longlink-database-{organization.id.hex}"

    async def delete_namespace(_client: object, name: str) -> None:
        """Accept repeat deletion of already-absent external namespaces."""

        assert name in (compute_namespace, database_namespace)
        calls.append(name)

    async def delete_storage(_self: object, organization_id: UUID, solutions: Sequence[UUID]) -> None:
        """Accept bucket cleanup once its external boundary recovers."""

        assert organization_id == organization.id
        assert list(solutions) == [solution.id]
        calls.append("storage")

    async def fail_storage(_self: object, organization_id: UUID, solutions: Sequence[UUID]) -> None:
        """Fail after namespace teardown under a real committed deletion lease."""

        assert organization_id == organization.id
        assert list(solutions) == [solution.id]
        assert calls == [compute_namespace, database_namespace]
        async with session_scope() as session:
            assert await session.get(OrganizationActivity, organization.id) is not None
        calls.append("storage failed")
        raise OSError("storage deletion unavailable")

    monkeypatch.setattr(organization_operations, "Kubernetes", DatabaseKubernetes)
    monkeypatch.setattr(organization_operations.utils, "delete_namespace", delete_namespace)
    monkeypatch.setattr(organization_operations.Storage, "delete", delete_storage)

    # Act
    with monkeypatch.context() as provider:
        provider.setattr(organization_operations.Storage, "delete", fail_storage)
        with pytest.raises(OSError, match="storage deletion unavailable"):
            await organization_operations.delete(organization.id)

    # Assert committed tombstones survive, but the failed owner's activity does not.
    async with session_scope() as session:
        retained_organization = await session.get(Organization, organization.id)
        assert retained_organization is not None
        assert retained_organization.deleted_at == deleted_at
        retained_solution = await session.get(Solution, solution.id)
        assert retained_solution is not None
        assert retained_solution.deleted_at == deleted_at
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
    users: tuple[User, User, User], monkeypatch: pytest.MonkeyPatch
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

    async def request(
        _self: stripe.HTTPXClient, method: str, url: str, _headers: object, _post_data: str | None = None
    ) -> tuple[bytes, int, dict[str, str]]:
        """Return two fixed Stripe pages through the real SDK's HTTP boundary."""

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
        elif method == "post" and parsed.path in (
            "/v1/checkout/sessions/cs_open_first/expire",
            "/v1/checkout/sessions/cs_open_second/expire",
        ):
            checkout_id = parsed.path.split("/")[-2]
            calls.append(checkout_id)
            payload = {"id": checkout_id, "object": "checkout.session", "status": "expired"}
        else:
            raise AssertionError(f"Unexpected Stripe request: {method} {url}")
        return json.dumps(payload).encode(), 200, {}

    async def delete_namespace(_client: object, name: str) -> None:
        """Record external namespace deletion after checkout expiration."""

        calls.append(name)

    async def delete_storage(_self: object, organization_id: UUID, solutions: Sequence[UUID]) -> None:
        """Accept external storage cleanup for the customer-backed Organization."""

        assert organization_id == organization.id
        assert list(solutions) == []
        calls.append("storage")

    monkeypatch.setattr(stripe.HTTPXClient, "request_async", request)
    monkeypatch.setattr(organization_operations, "Kubernetes", DatabaseKubernetes)
    monkeypatch.setattr(organization_operations.utils, "delete_namespace", delete_namespace)
    monkeypatch.setattr(organization_operations.Storage, "delete", delete_storage)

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
