import pytest
import aiosmtplib
import pytest_asyncio
from http import HTTPStatus
from main import app
from uuid import UUID, uuid4
from httpx2 import AsyncClient, ASGITransport
from datetime import UTC, datetime, timedelta
from sqlmodel import col, select
from factories import create_compute, create_solution, fetch_operations, create_organization, assert_no_new_operations
from src.utils import s3, mail, postgres
from contextlib import asynccontextmanager
from sqlalchemy import func, event, update, literal_column
from urllib.parse import urlencode
from unittest.mock import AsyncMock
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Mapper, object_session
from src.kubernetes import databases
from tests.conftest import kubernetes_client
from collections.abc import AsyncGenerator
from src.models.tags import TagKind
from src.models.roles import OrganizationRoles
from sqlalchemy.engine import URL, Connection
from botocore.exceptions import ClientError, BotoCoreError
from src.models.statuses import Status
from src.database.session import session_scope
from src.database.services import operations, invitations, organizations
from src.models.operations import OperationKind
from kubernetes.aio.dynamic import DynamicClient
from src.database.models.tags import OrganizationTag
from src.models.organizations import DatabaseState
from src.database.models.users import User
from src.database.models.solutions import Solution
from src.database.models.operations import Operation
from src.database.models.association import UserOrganization
from src.database.models.invitations import OrganizationInvitation
from kubernetes.aio.client.exceptions import ApiException
from kubernetes.aio.dynamic.exceptions import NotFoundError
from src.database.models.organizations import Organization


async def test_create_organization_persists_desired_state_and_queues_creation(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """Persist Organization desired state, owner membership, and infrastructure work."""
    # Arrange
    compute = await create_compute()

    # Act
    response = await clients[0].post("/api/v1/organizations", json={"name": "acme"})

    # Assert
    assert response.status_code == HTTPStatus.ACCEPTED
    payload = response.json()
    assert payload["name"] == "acme"
    async with session_scope() as session:
        organization = await session.get(Organization, UUID(payload["id"]))
        assert organization is not None
        memberships = await organizations.members(session, organization.id)
        default_tag = await session.scalar(
            select(OrganizationTag).where(OrganizationTag.organization_id == organization.id, OrganizationTag.kind == TagKind.all),
        )
    assert organization.name == "acme"
    expected_allocations = {
        "compute_cpu_millicores": 250,
        "database_cpu_millicores": 250,
        "compute_ram_bytes": 256 * 1024**2,
        "database_ram_bytes": 256 * 1024**2,
        "storage_bytes": 1024**3,
        "database_storage_bytes": 1024**3,
    }
    assert organization.model_dump(include=set(expected_allocations)) == expected_allocations
    assert default_tag is not None
    assert default_tag.name == "Company"

    # Creation persists an active Organization before asynchronous provisioning.
    assert organization.deleted_at is None

    # Creation assigns infrastructure without marking the Organization deleted.
    assert organization.compute_id == compute.id
    assert organization.database_state == DatabaseState.failed
    assert organization.status == Status.creating
    assert [(membership.user.id, membership.role) for membership in memberships] == [(users[0].id, OrganizationRoles.owner)]
    operations = await fetch_operations()
    assert len(operations) == 1
    assert operations[0].kind == OperationKind.organization_create
    assert operations[0].target_id == organization.id


async def test_create_organization_rolls_back_after_queue_insert_failure(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """Roll back Organization creation and owner access when the final queue write fails."""
    # Arrange
    await create_compute()
    inserted_targets: list[UUID] = []

    def fail_insert(_mapper: Mapper[Operation], connection: Connection, operation: Operation) -> None:
        """Interrupt the transaction after the real Organization, owner, and queue writes.

        Raises:
            RuntimeError: After the real writes, to verify transaction rollback.

        """
        # Confirm the failure occurs after persisted tenant state and the actual queue INSERT.
        assert operation.kind == OperationKind.organization_create
        assert connection.scalar(select(col(Organization.id)).where(col(Organization.id) == operation.target_id)) == operation.target_id
        assert (
            connection.scalar(
                select(col(UserOrganization.role)).where(
                    col(UserOrganization.user_id) == users[0].id,
                    col(UserOrganization.organization_id) == operation.target_id,
                ),
            )
            == OrganizationRoles.owner
        )
        assert connection.scalar(select(col(Operation.id)).where(col(Operation.id) == operation.id)) == operation.id
        inserted_targets.append(operation.target_id)
        msg = "queue INSERT failed"
        raise RuntimeError(msg)

    client = AsyncClient(
        transport=ASGITransport(app=app, raise_app_exceptions=False),
        base_url="http://testserver",
        cookies=clients[0].cookies,
        headers=clients[0].headers,
    )
    event.listen(Operation, "after_insert", fail_insert)
    try:
        # Act
        async with client:
            response = await client.post("/api/v1/organizations", json={"name": "acme"})
    finally:
        # Restore the SQLAlchemy listener even if the request fails unexpectedly.
        event.remove(Operation, "after_insert", fail_insert)

    # Assert
    assert response.status_code == HTTPStatus.INTERNAL_SERVER_ERROR
    assert response.json() == {"detail": "An unexpected error occurred. Please try again later."}
    assert len(inserted_targets) == 1
    async with session_scope() as session:
        assert await session.scalar(select(col(Organization.id))) is None
        assert await session.scalar(select(col(UserOrganization.organization_id))) is None
        assert await session.scalar(select(col(OrganizationTag.id))) is None
    assert await fetch_operations() == []


async def test_usage_edit_revalidates_ownership_and_payment_authorization(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Prevent nonowners and unapproved paid upgrades from changing capacity."""
    # Arrange
    organization = await create_organization(users[0])
    async with session_scope() as session:
        persisted = await session.get(Organization, organization.id)
        assert persisted is not None
        persisted.status = Status.running
        session.add(UserOrganization(user_id=users[1].id, organization_id=organization.id, role=OrganizationRoles.admin))
        await session.commit()
    usage = await clients[0].get(f"/api/v1/organizations/{organization.id}/usage")
    capacity = {
        name: usage.json()[name]
        for name in (
            "compute_cpu_millicores",
            "compute_ram_bytes",
            "storage_bytes",
            "database_cpu_millicores",
            "database_ram_bytes",
            "database_storage_bytes",
        )
    }
    capacity["compute_cpu_millicores"] += 1000

    # Act
    denied = await clients[1].patch(f"/api/v1/organizations/{organization.id}/usage", json=capacity)
    unpaid = await clients[0].patch(f"/api/v1/organizations/{organization.id}/usage", json=capacity)

    # Assert
    assert denied.status_code == HTTPStatus.FORBIDDEN
    assert unpaid.status_code == HTTPStatus.PAYMENT_REQUIRED
    unchanged = await clients[0].get(f"/api/v1/organizations/{organization.id}/usage")
    assert unchanged.json()["compute_cpu_millicores"] == capacity["compute_cpu_millicores"] - 1000

    # Cardless owners cannot fund a database increase by reducing another pool.
    capacity["compute_cpu_millicores"] -= 1000
    capacity["storage_bytes"] //= 2
    capacity["database_cpu_millicores"] += 250
    monkeypatch.setattr(databases, "provisioned_storage_bytes", AsyncMock(return_value=capacity["database_storage_bytes"]))
    split = await clients[0].patch(f"/api/v1/organizations/{organization.id}/usage", json=capacity)
    assert split.status_code == HTTPStatus.PAYMENT_REQUIRED


async def test_usage_counts_only_active_solutions_in_the_organization(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """Exclude deleted and other tenants' Solutions without reporting member counts."""
    # Arrange
    organization = await create_organization(users[0])
    foreign = await create_organization(users[1], name="foreign")
    await create_solution(organization, name="active")
    deleted_solution = await create_solution(organization, name="deleted")
    await create_solution(foreign, name="foreign")
    async with session_scope() as session:
        persisted_solution = await session.get(Solution, deleted_solution.id)
        assert persisted_solution is not None
        persisted_solution.deleted_at = datetime.now(UTC)
        await session.commit()

    # Act
    response = await clients[0].get(f"/api/v1/organizations/{organization.id}/usage")

    # Assert
    assert response.status_code == HTTPStatus.OK
    assert "users" not in response.json()
    assert response.json()["solutions"] == 1


@pytest.mark.parametrize(
    ("pool", "increase"),
    [
        ("compute_cpu_millicores", 250),
        ("compute_ram_bytes", 256 * 1024**2),
        ("storage_bytes", 1),
        ("database_cpu_millicores", 250),
        ("database_ram_bytes", 256 * 1024**2),
        ("database_storage_bytes", 1),
    ],
)
async def test_usage_edit_requires_payment_for_each_pool_increase(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    pool: str,
    increase: int,
) -> None:
    """Reject each independent pool increase before contacting providers."""
    # Arrange
    organization = await create_organization(users[0])
    async with session_scope() as session:
        persisted = await session.get(Organization, organization.id)
        assert persisted is not None
        persisted.status = Status.running
        await session.commit()
    response = await clients[0].get(f"/api/v1/organizations/{organization.id}/usage")
    capacity = {
        name: response.json()[name]
        for name in (
            "compute_cpu_millicores",
            "compute_ram_bytes",
            "storage_bytes",
            "database_cpu_millicores",
            "database_ram_bytes",
            "database_storage_bytes",
        )
    }
    capacity[pool] += increase

    # Act
    response = await clients[0].patch(f"/api/v1/organizations/{organization.id}/usage", json=capacity)

    # Assert
    assert response.status_code == HTTPStatus.PAYMENT_REQUIRED
    assert await fetch_operations() == []


async def test_usage_edit_accepts_database_pools_larger_than_compute_and_files(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Configure capacity without reserving another pool or decrypting an unused database password."""
    # Arrange
    organization = await create_organization(users[0])
    async with session_scope() as session:
        persisted = await session.get(Organization, organization.id)
        assert persisted is not None
        persisted.status = Status.running
        persisted.database_cpu_millicores = 1000
        persisted.database_ram_bytes = 1024**3
        await session.flush()
        await session.execute(
            update(Organization)
            .where(col(Organization.id) == organization.id)
            .values(database_password=literal_column("'unreadable'"))
            .execution_options(synchronize_session=False),
        )
        await session.commit()
    capacity = {
        "storage_bytes": 17,
        "compute_ram_bytes": 256 * 1024**2,
        "database_ram_bytes": 1024**3,
        "compute_cpu_millicores": 250,
        "database_storage_bytes": organization.database_storage_bytes,
        "database_cpu_millicores": 1000,
    }
    monkeypatch.setattr("src.kubernetes.client.api", AsyncMock(return_value=kubernetes_client()))
    monkeypatch.setattr(databases, "provisioned_storage_bytes", AsyncMock(return_value=organization.database_storage_bytes))
    monkeypatch.setattr(s3.S3, "usage", AsyncMock(return_value=17))

    # Act
    response = await clients[0].patch(f"/api/v1/organizations/{organization.id}/usage", json=capacity)

    # Assert
    assert response.status_code == HTTPStatus.OK
    [operation] = await fetch_operations()
    assert operation.allocation == capacity
    assert response.json()["storage_bytes"] == organization.storage_bytes
    assert response.json()["status"] == "creating"


@pytest.mark.parametrize("status", [Status.running, Status.failed])
async def test_usage_edit_rejects_desired_and_provisioned_database_shrinking(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
    status: Status,
) -> None:
    """Preserve database capacity even when provisioned PVCs exceed desired state."""
    # Arrange
    organization = await create_organization(users[0])
    async with session_scope() as session:
        persisted = await session.get(Organization, organization.id)
        assert persisted is not None
        persisted.database_storage_bytes *= 2
        persisted.status = status
        persisted.storage_bytes *= 4
        persisted.compute_cpu_millicores *= 2
        await session.commit()
    response = await clients[0].get(f"/api/v1/organizations/{organization.id}/usage")
    capacity = {
        name: response.json()[name]
        for name in (
            "compute_cpu_millicores",
            "compute_ram_bytes",
            "storage_bytes",
            "database_cpu_millicores",
            "database_ram_bytes",
            "database_storage_bytes",
        )
    }
    provisioned = AsyncMock(return_value=capacity["database_storage_bytes"] * 2)
    monkeypatch.setattr("src.kubernetes.client.api", AsyncMock(return_value=kubernetes_client()))
    monkeypatch.setattr(databases, "provisioned_storage_bytes", provisioned)
    smaller = {**capacity, "database_storage_bytes": capacity["database_storage_bytes"] // 2}
    same_disk = {**capacity, "compute_cpu_millicores": capacity["compute_cpu_millicores"] - 250}

    # Act
    desired_response = await clients[0].patch(f"/api/v1/organizations/{organization.id}/usage", json=smaller)
    provisioned_response = await clients[0].patch(f"/api/v1/organizations/{organization.id}/usage", json=same_disk)

    # Assert
    assert desired_response.status_code == HTTPStatus.CONFLICT
    assert provisioned_response.status_code == HTTPStatus.CONFLICT
    assert "provisioned" in provisioned_response.json()["detail"]
    provisioned.assert_awaited_once()

    # Failed reconciliation cannot reduce the previously confirmed database capacity.
    async with session_scope() as session:
        persisted = await session.get(Organization, organization.id)
        assert persisted is not None
        persisted.status = Status.failed
        await session.commit()
    provisioned.return_value = smaller["database_storage_bytes"]
    restored = await clients[0].patch(f"/api/v1/organizations/{organization.id}/usage", json=smaller)
    assert restored.status_code == HTTPStatus.CONFLICT


@pytest.mark.parametrize("previously_provisioned", [False, True])
async def test_usage_edit_preserves_current_files_on_downsize(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
    *,
    previously_provisioned: bool,
) -> None:
    """Reject capacity that cannot contain current files and persist a safe downsize."""
    # Arrange
    organization = await create_organization(users[0])
    async with session_scope() as session:
        persisted = await session.get(Organization, organization.id)
        assert persisted is not None
        persisted.storage_bytes *= 4
        persisted.status = Status.running if previously_provisioned else Status.failed
        persisted.provisioned_at = datetime.now(UTC) if previously_provisioned else None
        await session.commit()
    response = await clients[0].get(f"/api/v1/organizations/{organization.id}/usage")
    capacity = {
        name: response.json()[name]
        for name in (
            "compute_cpu_millicores",
            "compute_ram_bytes",
            "storage_bytes",
            "database_cpu_millicores",
            "database_ram_bytes",
            "database_storage_bytes",
        )
    }
    capacity["storage_bytes"] //= 2
    quota = capacity["storage_bytes"]
    provisioned = AsyncMock(return_value=capacity["database_storage_bytes"])
    monkeypatch.setattr("src.kubernetes.client.api", AsyncMock(return_value=kubernetes_client()))
    monkeypatch.setattr(databases, "provisioned_storage_bytes", provisioned)
    measurement = AsyncMock(side_effect=[TimeoutError(), quota + 1, quota, quota])
    monkeypatch.setattr(s3.S3, "usage", measurement)

    # Act
    unavailable = await clients[0].patch(f"/api/v1/organizations/{organization.id}/usage", json=capacity)
    rejected = await clients[0].patch(f"/api/v1/organizations/{organization.id}/usage", json=capacity)
    accepted = await clients[0].patch(f"/api/v1/organizations/{organization.id}/usage", json=capacity)
    pending = await clients[0].patch(f"/api/v1/organizations/{organization.id}/usage", json=capacity)

    # Assert
    assert unavailable.status_code == HTTPStatus.SERVICE_UNAVAILABLE
    assert unavailable.json() == {"detail": "Storage resources unavailable"}
    assert rejected.status_code == HTTPStatus.CONFLICT
    assert accepted.status_code == HTTPStatus.OK
    assert accepted.json()["status"] == "creating"
    assert pending.status_code == HTTPStatus.CONFLICT
    assert accepted.json()["storage_bytes"] == capacity["storage_bytes"] * 2
    async with session_scope() as session:
        persisted = await session.get(Organization, organization.id)
        assert persisted is not None
        assert persisted.storage_bytes == quota * 2
        operation = await operations.claim(session)
        assert operation is not None
        await operations.fail(session, operation, "Provider failed")
        await session.commit()

    # Provider outages must not be mistaken for an absent initial database.
    provisioned.side_effect = TimeoutError()
    unavailable = await clients[0].patch(f"/api/v1/organizations/{organization.id}/usage", json=capacity)
    assert unavailable.status_code == HTTPStatus.SERVICE_UNAVAILABLE

    # Only failed initial provisioning may retry without an existing Cluster.
    provisioned.side_effect = NotFoundError(ApiException(status=404))
    retried = await clients[0].patch(f"/api/v1/organizations/{organization.id}/usage", json=capacity)
    assert retried.status_code == (HTTPStatus.SERVICE_UNAVAILABLE if previously_provisioned else HTTPStatus.OK)
    if previously_provisioned:
        provisioned.side_effect = None
        retried = await clients[0].patch(f"/api/v1/organizations/{organization.id}/usage", json=capacity)

    # Failed reconciliation remains explicitly retryable with the same desired allocation.
    assert retried.status_code == HTTPStatus.OK
    assert retried.json()["status"] == "creating"


@pytest.mark.parametrize(
    "changes",
    [
        {"compute_cpu_millicores": 1699},
        {"compute_ram_bytes": 256 * 1024**2 - 1},
        {"database_storage_bytes": 100 * 1024**2 - 1},
        {"storage_bytes": 0},
        {"compute_cpu_millicores": True},
        {"database_ram_bytes": 256 * 1024**2 - 1},
        {"database_cpu_millicores": 249},
        {"storage_bytes": 2**53},
        {"compute_cpu_millicores": 100_000_000},
        {"cpu_millicores": 500},
    ],
)
async def test_usage_edit_validates_pool_minimums(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    changes: dict[str, int | bool],
) -> None:
    """Reject invalid pool capacity before mutating the Organization."""
    # Arrange
    organization = await create_organization(users[0])
    usage = await clients[0].get(f"/api/v1/organizations/{organization.id}/usage")
    capacity = {
        name: usage.json()[name]
        for name in (
            "compute_cpu_millicores",
            "compute_ram_bytes",
            "storage_bytes",
            "database_cpu_millicores",
            "database_ram_bytes",
            "database_storage_bytes",
        )
    }

    # Act
    response = await clients[0].patch(f"/api/v1/organizations/{organization.id}/usage", json={**capacity, **changes})

    # Assert
    assert response.status_code == HTTPStatus.UNPROCESSABLE_ENTITY
    unchanged = await clients[0].get(f"/api/v1/organizations/{organization.id}/usage")
    assert all(unchanged.json()[name] == value for name, value in capacity.items())


async def test_usage_edit_accepts_minimum_workload_capacity_and_positive_file_share(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Permit smaller purchased budgets while preserving real workload minimums."""
    # Arrange
    organization = await create_organization(users[0])
    async with session_scope() as session:
        persisted = await session.get(Organization, organization.id)
        assert persisted is not None
        persisted.database_storage_bytes = 100 * 1024**2
        persisted.status = Status.running
        await session.commit()
    capacity = {
        "compute_cpu_millicores": 250,
        "compute_ram_bytes": 256 * 1024**2,
        "storage_bytes": 1,
        "database_cpu_millicores": 250,
        "database_ram_bytes": 256 * 1024**2,
        "database_storage_bytes": 100 * 1024**2,
    }
    monkeypatch.setattr("src.kubernetes.client.api", AsyncMock(return_value=kubernetes_client()))
    monkeypatch.setattr(databases, "provisioned_storage_bytes", AsyncMock(return_value=capacity["database_storage_bytes"]))
    monkeypatch.setattr(s3.S3, "usage", AsyncMock(return_value=0))

    # Act
    response = await clients[0].patch(f"/api/v1/organizations/{organization.id}/usage", json=capacity)

    # Assert
    assert response.status_code == HTTPStatus.OK
    assert response.json()["compute_cpu_millicores"] == organization.compute_cpu_millicores
    async with session_scope() as session:
        persisted = await session.get(Organization, organization.id)
        assert persisted is not None
        assert persisted.storage_bytes == organization.storage_bytes
    [operation] = await fetch_operations()
    assert operation.allocation == capacity


async def test_usage_edit_can_update_desired_capacity_before_month_end_snapshot(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Allow desired edits while provisioning owns month-end capture of applied capacity."""
    # Arrange
    organization = await create_organization(users[0])
    async with session_scope() as session:
        persisted = await session.get(Organization, organization.id)
        assert persisted is not None
        persisted.storage_bytes *= 4
        persisted.status = Status.running
        persisted.stripe_payment_method_id = "pm_authorized"
        persisted.invoice_due_at = datetime(2020, 1, 1, tzinfo=UTC)
        persisted.provisioned_at = datetime.now(UTC)
        await session.commit()
    usage = await clients[0].get(f"/api/v1/organizations/{organization.id}/usage")
    capacity = {
        name: usage.json()[name]
        for name in (
            "compute_cpu_millicores",
            "compute_ram_bytes",
            "storage_bytes",
            "database_cpu_millicores",
            "database_ram_bytes",
            "database_storage_bytes",
        )
    }
    capacity["storage_bytes"] //= 2
    monkeypatch.setattr("src.kubernetes.client.api", AsyncMock(return_value=kubernetes_client()))
    monkeypatch.setattr(databases, "provisioned_storage_bytes", AsyncMock(return_value=capacity["database_storage_bytes"]))
    monkeypatch.setattr(s3.S3, "usage", AsyncMock(return_value=0))

    # Act
    response = await clients[0].patch(f"/api/v1/organizations/{organization.id}/usage", json=capacity)

    # Assert
    assert response.status_code == HTTPStatus.OK
    assert response.json()["status"] == "creating"
    async with session_scope() as session:
        persisted = await session.get(Organization, organization.id)
        assert persisted is not None
        assert persisted.storage_bytes == capacity["storage_bytes"] * 2


async def test_create_organization_enforces_the_per_user_beta_limit(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """Reject a user above the beta Organization limit without blocking another user."""
    # Arrange
    owner, other_user, _ = users
    compute = await create_compute()
    names = ("acme", "globex", "initech")
    for name in names:
        await create_organization(owner, name=name, compute=compute)

    # Act
    blocked_response = await clients[0].post("/api/v1/organizations", json={"name": "umbrella"})
    allowed_response = await clients[1].post("/api/v1/organizations", json={"name": "umbrella"})

    # Assert
    assert blocked_response.status_code == HTTPStatus.CONFLICT
    assert blocked_response.json() == {
        "detail": "Organization limit reached during the beta. Contact LongLink to request additional organizations.",
    }
    assert allowed_response.status_code == HTTPStatus.ACCEPTED
    assert allowed_response.json()["name"] == "umbrella"
    async with session_scope() as session:
        owner_organization_count = await session.scalar(
            select(func.count())
            .select_from(Organization)
            # Count only this creator's active Organizations for the beta limit.
            .where(col(Organization.created_id) == owner.id, col(Organization.deleted_at).is_(None)),
        )

        # The beta limit is per creator, not a global Organization count.
        other_user_organization_count = await session.scalar(
            select(func.count())
            .select_from(Organization)
            .where(col(Organization.created_id) == other_user.id, col(Organization.deleted_at).is_(None)),
        )
    assert owner_organization_count == len(names)
    assert other_user_organization_count == 1


async def test_create_organization_rejects_when_compute_registry_is_unavailable(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
) -> None:
    """Reject Organization creation when no ready Compute registry is available."""
    # Act
    response = await clients[0].post("/api/v1/organizations", json={"name": "acme"})

    # Assert
    assert response.status_code == HTTPStatus.SERVICE_UNAVAILABLE
    assert response.json() == {"detail": "No ready compute registry available"}
    async with session_scope() as session:
        assert await session.scalar(select(Organization)) is None
    assert await fetch_operations() == []


async def test_get_organization_by_id_returns_owner_membership(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """Return the authenticated owner's membership for an Organization UUID."""
    # Arrange
    organization = await create_organization(users[0])

    # Act
    response = await clients[0].get(f"/api/v1/organizations/{organization.id}")

    # Assert
    assert response.status_code == HTTPStatus.OK
    assert response.headers["cache-control"] == "no-store"
    assert response.json() == {"organization": {"id": str(organization.id), "name": "acme", "status": "creating"}, "role": "owner"}


@pytest.mark.usefixtures("database_runtime")
async def test_organization_visit_wakes_only_after_authorization_and_passive_reads_do_not(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Keep polling passive and wake retained PostgreSQL only for an authorized visit."""
    # Arrange
    organization = await create_organization(users[0])
    inactive_at = datetime.now(UTC).replace(microsecond=0) - timedelta(days=4)
    async with session_scope() as session:
        current = await session.get(Organization, organization.id)
        assert current is not None
        current.status = Status.running
        current.database_state = DatabaseState.sleeping
        current.last_active_at = inactive_at
        current.provisioned_at = inactive_at
        await session.commit()
    wakes: list[UUID] = []

    def wake(_cluster: DynamicClient, organization_id: UUID) -> None:
        """Observe retained database wake at the Kubernetes boundary."""
        wakes.append(organization_id)

    monkeypatch.setattr(databases, "wake", AsyncMock(side_effect=wake))

    # Act
    denied = await clients[1].get(f"/api/v1/organizations/{organization.id}")
    usage = await clients[0].get(f"/api/v1/organizations/{organization.id}/usage")
    measurement = await clients[0].get(f"/api/v1/organizations/{organization.id}/database")
    members = await clients[0].get(f"/api/v1/organizations/{organization.id}/members")

    # Assert
    assert denied.status_code == HTTPStatus.NOT_FOUND
    assert usage.status_code == HTTPStatus.OK
    assert usage.json()["database_state"] == "sleeping"
    assert measurement.status_code == HTTPStatus.SERVICE_UNAVAILABLE
    assert members.status_code == HTTPStatus.OK
    assert wakes == []
    async with session_scope() as session:
        current = await session.get(Organization, organization.id)
        assert current is not None
        assert current.database_state == DatabaseState.sleeping
        assert current.last_active_at == inactive_at

    # Act
    visit = await clients[0].get(f"/api/v1/organizations/{organization.id}")

    # Assert
    assert visit.status_code == HTTPStatus.OK
    assert visit.json()["organization"]["id"] == str(organization.id)
    assert wakes == [organization.id]
    async with session_scope() as session:
        current = await session.get(Organization, organization.id)
        assert current is not None
        assert current.database_state == DatabaseState.available
        assert current.last_active_at > inactive_at


async def test_get_organization_by_id_hides_cross_tenant_organization(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """Hide an Organization UUID from authenticated users without membership."""
    # Arrange
    organization = await create_organization(users[0])

    # Act
    response = await clients[1].get(f"/api/v1/organizations/{organization.id}")

    # Assert
    assert response.status_code == HTTPStatus.NOT_FOUND
    assert response.json() == {"detail": "Organization not found"}


async def test_get_organization_by_id_hides_deleted_organization(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """Hide deleted organizations even from their former owner."""
    # Arrange
    organization = await create_organization(users[0])
    deletion = await clients[0].delete(f"/api/v1/organizations/{organization.id}")
    assert deletion.status_code == HTTPStatus.ACCEPTED

    # Act
    response = await clients[0].get(f"/api/v1/organizations/{organization.id}")

    # Assert
    assert response.status_code == HTTPStatus.NOT_FOUND
    assert response.json() == {"detail": "Organization not found"}


async def test_get_organization_members_returns_access_roles(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """Return organization members and their access roles."""
    # Arrange
    owner = users[0]
    organization = await create_organization(owner)

    client = clients[0]

    # Act
    response = await client.get(f"/api/v1/organizations/{organization.id}/members")

    # Assert
    assert response.status_code == HTTPStatus.OK
    assert response.headers["cache-control"] == "no-store"

    payload = response.json()
    assert payload[0]["user"]["id"] == str(owner.id)
    assert payload[0]["role"] == "owner"


async def test_get_organization_solutions_omits_deleted_solutions(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """List active solutions without exposing an organization's deleted solutions."""
    # Arrange
    organization = await create_organization(users[0])
    active = await create_solution(organization, name="active")
    deleted = await create_solution(organization, name="deleted")
    async with session_scope() as session:
        persisted = await session.get(Solution, deleted.id)
        assert persisted is not None
        persisted.deleted_at = datetime.now(UTC)
        await session.commit()

    # Act
    response = await clients[0].get(f"/api/v1/organizations/{organization.id}/solutions")

    # Assert
    assert response.status_code == HTTPStatus.OK
    assert response.headers["cache-control"] == "no-store"
    assert [item["id"] for item in response.json()] == [str(active.id)]


async def test_get_organization_solutions_rejects_another_organization_owner(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """Keep solution metadata isolated between organization owners."""
    # Arrange
    target = await create_organization(users[0], name="target")
    await create_organization(users[1], name="requester")

    # Act
    response = await clients[1].get(f"/api/v1/organizations/{target.id}/solutions")

    # Assert
    assert response.status_code == HTTPStatus.FORBIDDEN
    assert response.json() == {"detail": "Access required"}


@pytest.mark.parametrize("name", [pytest.param("", id="empty"), pytest.param("a" * 129, id="too-long")])
async def test_create_organization_rejects_invalid_name_without_persisting_state(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    name: str,
) -> None:
    """Reject organization names outside the 1-128 character contract without side effects."""
    # Act
    response = await clients[0].post("/api/v1/organizations", json={"name": name})

    # Assert
    assert response.status_code == HTTPStatus.UNPROCESSABLE_ENTITY
    async with session_scope() as session:
        assert await session.scalar(select(Organization)) is None
    assert await fetch_operations() == []


async def test_delete_organization_soft_deletes_and_returns_reconciliation_operation(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """Allow active owners to retry Organization cleanup and return its transitional state."""
    # Arrange
    owner, second_owner = users[0], users[2]
    organization = await create_organization(owner)
    async with session_scope() as session:
        session.add(UserOrganization(user_id=second_owner.id, organization_id=organization.id, role=OrganizationRoles.owner))
        await session.commit()

    # Act
    response = await clients[0].delete(f"/api/v1/organizations/{organization.id}")
    retry_response = await clients[2].delete(f"/api/v1/organizations/{organization.id}")

    # Assert
    assert response.status_code == HTTPStatus.ACCEPTED
    payload = response.json()
    assert retry_response.status_code == HTTPStatus.ACCEPTED
    assert retry_response.json()["id"] == payload["id"]
    assert payload["id"] == str(organization.id)
    recorded_operations = await fetch_operations()
    deletion = next(item for item in recorded_operations if item.kind == OperationKind.organization_delete)
    assert deletion.target_id == organization.id

    # Retain the original deletion attribution when another owner retries cleanup.
    async with session_scope() as session:
        deleted_organization = await session.get(Organization, organization.id)
        assert deleted_organization is not None
        assert deleted_organization.deleted_at is not None
        assert (deleted_organization.deleted_id, deleted_organization.updated_id) == (owner.id, owner.id)


async def test_delete_organization_rejects_tombstone_retry_from_another_user(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """Only the user who created an Organization tombstone may retry its cleanup."""
    # Arrange
    owner = users[0]
    organization = await create_organization(owner)
    first_response = await clients[0].delete(f"/api/v1/organizations/{organization.id}")

    # Act
    retry_response = await clients[1].delete(f"/api/v1/organizations/{organization.id}")

    # Assert
    assert first_response.status_code == HTTPStatus.ACCEPTED
    assert retry_response.status_code == HTTPStatus.FORBIDDEN
    assert retry_response.json() == {"detail": "Access required"}


async def test_delete_organization_requires_owner_or_platform_admin(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """Reject non-owner deletes while allowing a platform administrator without membership."""
    # Arrange
    platform_admin, org_admin = users[0], users[1]
    owned_organization = await create_organization(platform_admin)
    admin_owned_organization = await create_organization(org_admin, name="globex")
    async with session_scope() as session:
        session.add(UserOrganization(user_id=org_admin.id, organization_id=owned_organization.id, role=OrganizationRoles.admin))
        await session.commit()
    previous_operations = await fetch_operations()

    # Act
    non_owner_response = await clients[1].delete(f"/api/v1/organizations/{owned_organization.id}")

    # Assert
    assert non_owner_response.status_code == HTTPStatus.FORBIDDEN
    assert non_owner_response.json() == {"detail": "Permission required"}
    await assert_no_new_operations(previous_operations)

    # Verify a platform administrator can delete without Organization membership.
    platform_admin_response = await clients[0].delete(f"/api/v1/organizations/{admin_owned_organization.id}")
    assert platform_admin_response.status_code == HTTPStatus.ACCEPTED
    async with session_scope() as session:
        protected_organization = await session.get(Organization, owned_organization.id)
        deleted_organization = await session.get(Organization, admin_owned_organization.id)
    assert protected_organization is not None
    assert protected_organization.deleted_at is None
    assert deleted_organization is not None
    assert deleted_organization.deleted_at is not None


async def test_other_organization_user_cannot_delete_solution(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """Reject Solution deletion across Organization boundaries."""
    # Create isolated organizations owned by different users.
    target_owner, other_owner, _ = users
    target_organization = await create_organization(target_owner)
    await create_organization(other_owner, name="globex")
    target_solution = await create_solution(target_organization)
    previous_operations = await fetch_operations()
    client = clients[1]

    # Attempt Solution deletion with only another organization's access.
    delete_response = await client.delete(f"/api/v1/solutions/{target_solution.id}")

    # Verify the denied request leaves the target solution and operation queue unchanged.
    assert delete_response.status_code == HTTPStatus.FORBIDDEN
    assert delete_response.json() == {"detail": "Access required"}
    async with session_scope() as session:
        persisted = await session.get(Solution, target_solution.id)
    assert persisted is not None
    assert persisted.deleted_at is None
    await assert_no_new_operations(previous_operations)


@pytest_asyncio.fixture
async def measured_storage_organization(
    monkeypatch: pytest.MonkeyPatch,
    users: tuple[User, User, User],
    usage: int | Exception,
) -> Organization:
    """Bind controlled storage measurement to a real Organization bucket.

    Returns:
        The Organization measured at the external storage boundary.

    """
    organization = await create_organization(users[0])

    def storage_usage(bucket: str) -> int:
        """Return usage or raise the configured storage backend failure.

        Returns:
            The configured logical object usage in bytes when measurement succeeds.

        """
        # Keep the tenant selection and configured outcome observable at the storage boundary.
        assert bucket == f"longlink-{organization.id.hex}"
        if isinstance(usage, Exception):
            raise usage
        return usage

    monkeypatch.setattr(s3.S3, "usage", AsyncMock(side_effect=storage_usage))
    return organization


@pytest.mark.parametrize(
    # Usage measurement failures return a stable unavailable response.
    ("usage", "expected_status", "expected_usage"),
    [
        # Usage responses distinguish successful measurement from unavailable storage.
        pytest.param(4096, 200, 4096, id="available"),
        pytest.param(ClientError({"Error": {"Code": "InternalError"}}, "ListObjectsV2"), 503, None, id="backend-unavailable"),
        pytest.param(TimeoutError(), 503, None, id="timeout"),
        # Provider SDK failures are unavailable measurements, not zero usage.
        pytest.param(BotoCoreError(), 503, None, id="botocore-error"),
    ],
)
async def test_organization_storage_usage_returns_usage_or_unavailable(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    measured_storage_organization: Organization,
    expected_status: int,
    expected_usage: int | None,
) -> None:
    """Return storage usage or translate a backend failure."""
    # Arrange
    organization = measured_storage_organization

    # Act
    response = await clients[0].get(f"/api/v1/organizations/{organization.id}/storage")

    # Assert
    assert response.status_code == expected_status
    if expected_status == HTTPStatus.OK:
        expected_payload = {"space_used": expected_usage, "quota_bytes": organization.storage_bytes}
    else:
        expected_payload = {"detail": "Storage resources unavailable"}
    assert response.json() == expected_payload


async def test_organization_storage_endpoint_allows_members(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Allow storage usage for organization members."""
    # Arrange
    owner, regular_member, _ = users
    organization = await create_organization(owner)

    async with session_scope() as session:
        session.add(UserOrganization(user_id=regular_member.id, organization_id=organization.id, role=OrganizationRoles.write))
        await session.commit()

    def storage_usage(bucket: str) -> int:
        """Return the bucket's live usage.

        Returns:
            Zero bytes for the empty bucket.

        """
        # Verify member access still selects the requested Organization's bucket.
        assert bucket == f"longlink-{organization.id.hex}"
        return 0

    monkeypatch.setattr(s3.S3, "usage", AsyncMock(side_effect=storage_usage))
    client = clients[1]

    # Act
    response = await client.get(f"/api/v1/organizations/{organization.id}/storage")

    # Assert
    assert response.status_code == HTTPStatus.OK
    assert response.json() == {"space_used": 0, "quota_bytes": organization.storage_bytes}


async def test_organization_storage_endpoint_rejects_non_members(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Reject storage inspection before constructing a tenant provider."""
    # Arrange
    organization = await create_organization(users[0])

    def unexpected_provider(*_args: object) -> object:
        """Fail if denied resource inspection constructs a provider.

        Raises:
            AssertionError: Always, because denied inspection must stop before provider construction.

        """
        msg = "cross-tenant resource access reached a provider"
        raise AssertionError(msg)

    monkeypatch.setattr(s3, "S3", unexpected_provider)

    # Act
    response = await clients[1].get(f"/api/v1/organizations/{organization.id}/storage")

    # Assert
    assert response.status_code == HTTPStatus.FORBIDDEN
    assert response.json() == {"detail": "Access required"}


@pytest.mark.parametrize("usage", [4096, TimeoutError(), OSError("tunnel closed"), SQLAlchemyError("database unavailable")])
async def test_organization_database_usage_measures_after_commit_and_releases_tunnel(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
    usage: int | Exception,
) -> None:
    """Measure the authorized tenant outside its read transaction and close failed tunnels."""
    # Arrange
    organization = await create_organization(users[0])
    async with session_scope() as session:
        persisted = await session.get(Organization, organization.id)
        assert persisted is not None
        persisted.database_state = DatabaseState.available
        persisted.database_storage_bytes = 1_000_000_001
        session.add(UserOrganization(user_id=users[1].id, organization_id=organization.id, role=OrganizationRoles.read))
        await session.commit()
    released: list[UUID] = []

    def measure(organization_id: UUID) -> int:
        """Measure or fail at the external SQL boundary.

        Returns:
            The configured database usage in bytes when measurement succeeds.

        """
        assert organization_id == organization.id
        if isinstance(usage, Exception):
            raise usage
        return usage

    @asynccontextmanager
    async def connection(target: Organization, _cluster: DynamicClient) -> AsyncGenerator[postgres.Postgres]:
        """Provide the external tunnel while checking the caller released its transaction.

        Yields:
            The database adapter after asserting that the caller's transaction is released.

        """
        assert target.id == organization.id
        session = object_session(target)
        assert session is not None
        assert not session.in_transaction()
        url = URL.create(
            "postgresql+psycopg",
            host="localhost",
            port=5432,
            username="postgres",
            password=target.database_password,
        )
        database = postgres.Postgres(url)
        try:
            yield database
        finally:
            released.append(target.id)

    monkeypatch.setattr("src.kubernetes.client.api", AsyncMock(return_value=kubernetes_client()))
    monkeypatch.setattr(databases, "connection", connection)
    monkeypatch.setattr(postgres.Postgres, "usage", AsyncMock(side_effect=measure))

    # Act
    response = await clients[1].get(f"/api/v1/organizations/{organization.id}/database")

    # Assert
    if isinstance(usage, Exception):
        assert response.status_code == HTTPStatus.SERVICE_UNAVAILABLE
        assert response.json() == {"detail": "Database usage unavailable"}
    else:
        assert response.status_code == HTTPStatus.OK
        assert response.json() == {"space_used": 4096, "quota_bytes": 1_000_000_001}
    assert released == [organization.id]
    assert await fetch_operations() == []


async def test_organization_database_usage_rejects_nonmembers_and_unavailable_state_before_provider_io(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Reject foreign and unavailable database inspection without provisioning or repair."""
    # Arrange
    organization = await create_organization(users[0])

    def unexpected_provider(*_args: object) -> object:
        """Reject any provider construction for denied or unavailable inspection.

        Raises:
            AssertionError: Always, because admission failure must precede provider construction.

        """
        msg = "database usage reached a provider"
        raise AssertionError(msg)

    monkeypatch.setattr("src.kubernetes.client.api", unexpected_provider)

    # Act
    denied = await clients[1].get(f"/api/v1/organizations/{organization.id}/database")
    unavailable = await clients[0].get(f"/api/v1/organizations/{organization.id}/database")

    # Assert
    assert denied.status_code == HTTPStatus.FORBIDDEN
    assert denied.json() == {"detail": "Access required"}
    assert unavailable.status_code == HTTPStatus.SERVICE_UNAVAILABLE
    assert unavailable.json() == {"detail": "Database usage unavailable"}
    assert await fetch_operations() == []


async def test_get_organization_invitations_restricts_visibility(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """Return pending invitations only to Organization managers."""
    # Arrange
    owner, invitee, regular_member = users
    organization = await create_organization(owner)
    invitation = OrganizationInvitation(organization_id=organization.id, email=invitee.email, role=OrganizationRoles.write)
    async with session_scope() as session:
        session.add(invitation)
        session.add(
            OrganizationInvitation(
                organization_id=organization.id,
                email="expired@example.com",
                # Expired invitations must not be returned as active access.
                role=OrganizationRoles.write,
                created_at=datetime(2020, 1, 1, tzinfo=UTC),
            ),
        )
        session.add(UserOrganization(user_id=regular_member.id, organization_id=organization.id, role=OrganizationRoles.write))
        await session.commit()

    # Act
    response = await clients[0].get(f"/api/v1/organizations/{organization.id}/invitations")
    regular_member_response = await clients[2].get(f"/api/v1/organizations/{organization.id}/invitations")

    # Assert
    assert response.status_code == HTTPStatus.OK
    assert regular_member_response.status_code == HTTPStatus.OK
    assert len(response.json()) == 1
    invitation_payload = response.json()[0]
    assert invitation_payload["id"] == str(invitation.id)
    assert invitation_payload["email"] == invitee.email
    assert invitation_payload["role"] == "write"
    assert regular_member_response.json() == []


async def test_list_organizations_returns_stable_page_and_active_total(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """Return a stable page while counting all active organizations."""
    # Arrange
    owner = users[0]
    organization = await create_organization(owner, name="acme")
    await create_organization(owner, name="globex")
    client = clients[0]

    # Act
    response = await client.get("/api/v1/organizations?page=2&page_size=1")

    # Assert
    assert response.status_code == HTTPStatus.OK
    assert response.json() == {"items": [{"id": str(organization.id), "name": "acme", "status": "creating"}], "total": 2}


async def test_delete_organization_returns_not_found_for_unknown_identifier(clients: tuple[AsyncClient, AsyncClient, AsyncClient]) -> None:
    """Return the organization-specific error for a missing deletion target."""
    # Act
    response = await clients[0].delete(f"/api/v1/organizations/{uuid4()}")

    # Assert
    assert response.status_code == HTTPStatus.NOT_FOUND
    assert response.json() == {"detail": "Organization not found"}


async def test_get_organization_members_returns_403_for_non_member(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """Reject access when the authenticated user is not a member of the org."""
    # Arrange
    owner = users[0]
    organization = await create_organization(owner)
    client = clients[1]

    # Act
    response = await client.get(f"/api/v1/organizations/{organization.id}/members")

    # Assert
    assert response.status_code == HTTPStatus.FORBIDDEN
    assert response.json() == {"detail": "Access required"}


@pytest.mark.parametrize(
    ("client_index", "caller_role"),
    [pytest.param(0, None, id="owner"), pytest.param(1, OrganizationRoles.maintain, id="maintainer")],
)
async def test_organization_member_creates_organization_invitation(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    captured_mail: AsyncMock,
    client_index: int,
    caller_role: OrganizationRoles | None,
) -> None:
    """Allow owners and maintainers to create pending invitations."""
    # Arrange
    owner, _, invitee = users
    organization = await create_organization(owner)
    if caller_role is not None:
        caller = users[client_index]
        async with session_scope() as session:
            session.add(UserOrganization(user_id=caller.id, organization_id=organization.id, role=caller_role))
            await session.commit()

    # Act
    response = await clients[client_index].post(
        f"/api/v1/organizations/{organization.id}/invitations",
        json={"email": invitee.email, "role": "write"},
    )

    # Assert
    assert response.status_code == HTTPStatus.NO_CONTENT
    assert response.content == b""
    async with session_scope() as session:
        invitations_list = await invitations.fetch(session, organization.id)
    assert [(item.email, item.role) for item in invitations_list] == [(invitee.email, OrganizationRoles.write)]
    captured_mail.assert_awaited_once()
    message = captured_mail.await_args_list[0].args
    assert message[0] == invitee.email
    assert f"http://localhost:5173/login?{urlencode({'email': invitee.email})}" in message[2]
    assert message[3] is not None


async def test_organization_invitation_reports_email_delivery_failure_and_keeps_invitation(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Tell the inviter when SMTP rejects delivery while keeping the saved invitation resendable."""
    # Arrange
    owner, _, invitee = users
    organization = await create_organization(owner)

    monkeypatch.setattr(mail, "send_mail", AsyncMock(side_effect=aiosmtplib.SMTPConnectError("Connection refused")))

    # Act
    response = await clients[0].post(f"/api/v1/organizations/{organization.id}/invitations", json={"email": invitee.email, "role": "write"})

    # Assert
    assert response.status_code == HTTPStatus.SERVICE_UNAVAILABLE
    assert response.json() == {
        "detail": "The invitation was saved, but its email could not be sent. Invite the same address again to resend it.",
    }
    async with session_scope() as session:
        invitations_list = await invitations.fetch(session, organization.id)
    assert [(item.email, item.role) for item in invitations_list] == [(invitee.email, OrganizationRoles.write)]


@pytest.mark.parametrize("payload", [{"email": "not-an-email", "role": "write"}, {"email": "invitee@example.com", "role": "unknown"}])
async def test_organization_invitation_rejects_invalid_payload_without_side_effects(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    captured_mail: AsyncMock,
    payload: dict[str, str],
) -> None:
    """Reject malformed invitation fields before persisting or delivering an invitation."""
    # Arrange
    organization = await create_organization(users[0])

    # Act
    response = await clients[0].post(f"/api/v1/organizations/{organization.id}/invitations", json=payload)

    # Assert
    assert response.status_code == HTTPStatus.UNPROCESSABLE_ENTITY
    assert response.json() == {"detail": "Invalid request. Please check your input and try again."}
    async with session_scope() as session:
        assert await invitations.fetch(session, organization.id) == []
    captured_mail.assert_not_awaited()


async def test_reinviting_email_replaces_pending_organization_role(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    captured_mail: AsyncMock,
) -> None:
    """Keep one invitation while replacing its role on re-invitation."""
    # Arrange
    owner, _, invitee = users
    organization = await create_organization(owner)

    # Act
    first_response = await clients[0].post(
        f"/api/v1/organizations/{organization.id}/invitations",
        json={"email": invitee.email.upper(), "role": "read"},
    )
    assert first_response.status_code == HTTPStatus.NO_CONTENT

    # Backdate the persisted grant before renewing it through the same endpoint.
    async with session_scope() as session:
        invitation = await session.scalar(
            select(OrganizationInvitation).where(col(OrganizationInvitation.organization_id) == organization.id),
        )
        assert invitation is not None
        assert invitation.email == invitee.email
        assert invitation.role == OrganizationRoles.read
        invitation_id = invitation.id
        original_created_at = datetime(2026, 1, 1, tzinfo=UTC)
        invitation.created_at = original_created_at
        await session.commit()

    # Act
    second_response = await clients[0].post(
        f"/api/v1/organizations/{organization.id}/invitations",
        json={"email": invitee.email, "role": "write"},
    )
    async with session_scope() as session:
        invitations_list = await invitations.fetch(session, organization.id)

    # Assert
    assert second_response.status_code == HTTPStatus.NO_CONTENT
    assert [(item.id, item.email, item.role) for item in invitations_list] == [(invitation_id, invitee.email, OrganizationRoles.write)]
    assert invitations_list[0].created_at > original_created_at
    assert [delivery.args[0] for delivery in captured_mail.await_args_list] == [invitee.email, invitee.email]


async def test_organization_maintainer_cannot_replace_pending_owner_invitation(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    captured_mail: AsyncMock,
) -> None:
    """Reject replacing an existing grant above the caller's role with an allowed role."""
    # Arrange
    owner, maintainer, invitee = users
    organization = await create_organization(owner)
    invitation = OrganizationInvitation(organization_id=organization.id, email=invitee.email, role=OrganizationRoles.owner)
    async with session_scope() as session:
        session.add(UserOrganization(user_id=maintainer.id, organization_id=organization.id, role=OrganizationRoles.maintain))
        session.add(invitation)
        await session.commit()
    async with session_scope() as session:
        original = await session.get(OrganizationInvitation, invitation.id)
        assert original is not None
        original_created_at = original.created_at

    # Act
    response = await clients[1].post(f"/api/v1/organizations/{organization.id}/invitations", json={"email": invitee.email, "role": "write"})

    # Assert
    assert response.status_code == HTTPStatus.FORBIDDEN
    assert response.json() == {"detail": "Invitation role permissions required"}
    captured_mail.assert_not_awaited()
    async with session_scope() as session:
        invitations_list = await invitations.fetch(session, organization.id)
        assert [(item.id, item.email, item.role, item.created_at) for item in invitations_list] == [
            (invitation.id, invitee.email, OrganizationRoles.owner, original_created_at),
        ]


async def test_organization_owner_revokes_pending_invitation(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """Allow an Organization owner to revoke one pending invitation."""
    # Arrange
    owner, invitee = users[0], users[1]
    organization = await create_organization(owner)
    invitation = OrganizationInvitation(organization_id=organization.id, email=invitee.email, role=OrganizationRoles.write)
    async with session_scope() as session:
        session.add(invitation)
        await session.commit()

    # Act
    response = await clients[0].delete(f"/api/v1/organizations/{organization.id}/invitations/{invitation.id}")

    # Assert
    assert response.status_code == HTTPStatus.NO_CONTENT
    async with session_scope() as session:
        assert await session.get(OrganizationInvitation, invitation.id) is None


async def test_organization_maintainer_cannot_revoke_invitation_above_their_role(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """Reject revocation of a pending grant above the caller's current role."""
    # Arrange
    owner, maintainer, invitee = users
    organization = await create_organization(owner)
    invitation = OrganizationInvitation(organization_id=organization.id, email=invitee.email, role=OrganizationRoles.owner)
    async with session_scope() as session:
        session.add(UserOrganization(user_id=maintainer.id, organization_id=organization.id, role=OrganizationRoles.maintain))
        session.add(invitation)
        await session.commit()

    # Act
    response = await clients[1].delete(f"/api/v1/organizations/{organization.id}/invitations/{invitation.id}")

    # Assert
    assert response.status_code == HTTPStatus.FORBIDDEN
    assert response.json() == {"detail": "Invitation role permissions required"}
    async with session_scope() as session:
        assert await session.get(OrganizationInvitation, invitation.id) is not None


async def test_organization_member_cannot_revoke_another_organizations_invitation(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """Reject an invitation identifier that belongs to another Organization."""
    # Arrange
    first_owner, second_owner, invitee = users
    first_organization = await create_organization(first_owner, name="first")
    second_organization = await create_organization(second_owner, name="second")
    invitation = OrganizationInvitation(organization_id=second_organization.id, email=invitee.email, role=OrganizationRoles.write)
    async with session_scope() as session:
        session.add(invitation)
        await session.commit()

    # Act
    response = await clients[0].delete(f"/api/v1/organizations/{first_organization.id}/invitations/{invitation.id}")

    # Assert
    assert response.status_code == HTTPStatus.NOT_FOUND
    assert response.json() == {"detail": "Invitation not found"}
    async with session_scope() as session:
        persisted = await session.get(OrganizationInvitation, invitation.id)
    assert persisted is not None
    assert persisted.organization_id == second_organization.id
    assert persisted.email == invitee.email
    assert persisted.role == OrganizationRoles.write


async def test_create_organization_invitation_rejects_active_member(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    captured_mail: AsyncMock,
) -> None:
    """Reject invitations for users who already have active organization access."""
    # Arrange
    owner, member = users[0], users[1]
    organization = await create_organization(owner)
    async with session_scope() as session:
        session.add(UserOrganization(user_id=member.id, organization_id=organization.id, role=OrganizationRoles.read))
        await session.commit()

    # Act
    response = await clients[0].post(f"/api/v1/organizations/{organization.id}/invitations", json={"email": member.email, "role": "read"})

    # Assert
    assert response.status_code == HTTPStatus.CONFLICT
    assert response.json() == {"detail": "User is already a member"}
    async with session_scope() as session:
        assert await invitations.fetch(session, organization.id) == []
    captured_mail.assert_not_awaited()


async def test_create_organization_invitation_rejects_role_above_caller(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    captured_mail: AsyncMock,
) -> None:
    """Reject invitations that grant more access than the caller has."""
    # Arrange
    owner, maintainer, invitee = users
    organization = await create_organization(owner)
    async with session_scope() as session:
        session.add(UserOrganization(user_id=maintainer.id, organization_id=organization.id, role=OrganizationRoles.maintain))
        await session.commit()
    client = clients[1]

    # Act
    response = await client.post(f"/api/v1/organizations/{organization.id}/invitations", json={"email": invitee.email, "role": "admin"})

    # Assert
    assert response.status_code == HTTPStatus.FORBIDDEN
    assert response.json() == {"detail": "Invitation role permissions required"}
    async with session_scope() as session:
        assert await invitations.fetch(session, organization.id) == []
    captured_mail.assert_not_awaited()


async def test_update_organization_member_changes_role(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """Allow organization owners to change member roles."""
    # Arrange
    owner, member = users[0], users[1]
    organization = await create_organization(owner)
    async with session_scope() as session:
        persisted = await session.get(Organization, organization.id)
        assert persisted is not None
        persisted.database_state = DatabaseState.available
        session.add(UserOrganization(user_id=member.id, organization_id=organization.id, role=OrganizationRoles.write))
        await session.commit()

    client = clients[0]

    # Act
    response = await client.patch(f"/api/v1/organizations/{organization.id}/members/{member.id}", json={"role": "admin"})

    # Assert
    assert response.status_code == HTTPStatus.NO_CONTENT
    async with session_scope() as session:
        updated_members = await organizations.members(session, organization.id)
        persisted = await session.get(Organization, organization.id)
        assert persisted is not None
        assert persisted.database_state == DatabaseState.available
    updated_member = next(membership for membership in updated_members if membership.user.id == member.id)
    assert updated_member.role == OrganizationRoles.admin


async def test_update_organization_member_keeps_unchanged_role_without_persistence(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """Keep an unchanged member role without rewriting audit fields or requesting projection."""
    # Arrange
    owner, member = users[0], users[1]
    organization = await create_organization(owner)
    async with session_scope() as session:
        persisted = await session.get(Organization, organization.id)
        assert persisted is not None
        persisted.database_state = DatabaseState.available
        session.add(UserOrganization(user_id=member.id, organization_id=organization.id, role=OrganizationRoles.write))
        await session.commit()

    # Capture persisted membership metadata before attempting the change.
    async with session_scope() as session:
        original = next(item for item in await organizations.members(session, organization.id) if item.user_id == member.id)
        original_updated_at = original.updated_at

    # Act
    response = await clients[0].patch(f"/api/v1/organizations/{organization.id}/members/{member.id}", json={"role": "write"})

    # Assert
    assert response.status_code == HTTPStatus.NO_CONTENT
    async with session_scope() as session:
        unchanged = next(item for item in await organizations.members(session, organization.id) if item.user_id == member.id)
        persisted = await session.get(Organization, organization.id)
        assert persisted is not None
        assert persisted.database_state == DatabaseState.available
    assert unchanged.role == OrganizationRoles.write
    assert unchanged.updated_at == original_updated_at


async def test_update_organization_member_returns_not_found_for_non_member(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """Return the public missing-member error without synchronizing users."""
    # Arrange
    organization = await create_organization(users[0])

    # Act
    response = await clients[0].patch(f"/api/v1/organizations/{organization.id}/members/{users[2].id}", json={"role": "admin"})

    # Assert
    assert response.status_code == HTTPStatus.NOT_FOUND
    assert response.json() == {"detail": "Organization member not found"}
    async with session_scope() as session:
        assert [membership.user_id for membership in await organizations.members(session, organization.id)] == [users[0].id]


async def test_update_organization_member_cannot_change_another_organizations_member(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """Scope member updates to the organization named in the request."""
    # Arrange
    requested_organization = await create_organization(users[0], name="requested")
    other_organization = await create_organization(users[1], name="other")
    async with session_scope() as session:
        session.add(UserOrganization(user_id=users[2].id, organization_id=other_organization.id, role=OrganizationRoles.write))
        await session.commit()

    # Act
    response = await clients[0].patch(f"/api/v1/organizations/{requested_organization.id}/members/{users[2].id}", json={"role": "admin"})

    # Assert
    assert response.status_code == HTTPStatus.NOT_FOUND
    assert response.json() == {"detail": "Organization member not found"}
    async with session_scope() as session:
        other_members = await organizations.members(session, other_organization.id)
    assert next(member for member in other_members if member.user_id == users[2].id).role == OrganizationRoles.write


@pytest.mark.parametrize("deleted_coowner", [False, True])
async def test_update_organization_member_rejects_demoting_last_owner(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    *,
    deleted_coowner: bool,
) -> None:
    """Keep the last active owner even when a deleted user retains an owner membership."""
    # Arrange
    owner = users[0]
    organization = await create_organization(owner)
    if deleted_coowner:
        async with session_scope() as session:
            session.add(UserOrganization(user_id=users[1].id, organization_id=organization.id, role=OrganizationRoles.owner))
            await session.execute(update(User).where(col(User.id) == users[1].id).values(deleted_at=datetime.now(UTC)))
            await session.commit()

    # Act
    response = await clients[0].patch(f"/api/v1/organizations/{organization.id}/members/{owner.id}", json={"role": "admin"})

    # Assert
    assert response.status_code == HTTPStatus.CONFLICT
    assert response.json() == {"detail": "Organization must have at least one owner"}
    async with session_scope() as session:
        membership = next(item for item in await organizations.members(session, organization.id) if item.user_id == owner.id)
    assert membership.role == OrganizationRoles.owner


async def test_update_organization_member_allows_demoting_owner_when_another_remains(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """Permit owner demotion when another owner keeps the organization accessible."""
    # Arrange
    organization = await create_organization(users[0])
    async with session_scope() as session:
        session.add(UserOrganization(user_id=users[1].id, organization_id=organization.id, role=OrganizationRoles.owner))
        await session.commit()

    # Act
    response = await clients[0].patch(f"/api/v1/organizations/{organization.id}/members/{users[0].id}", json={"role": "admin"})

    # Assert
    assert response.status_code == HTTPStatus.NO_CONTENT
    async with session_scope() as session:
        memberships = await organizations.members(session, organization.id)
    assert {member.user_id: member.role for member in memberships} == {
        users[0].id: OrganizationRoles.admin,
        users[1].id: OrganizationRoles.owner,
    }


async def test_update_organization_member_rejects_owner_escalation_from_admin(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """Reject owner grants from organization admins."""
    # Arrange
    owner, admin, member = users
    organization = await create_organization(owner)
    async with session_scope() as session:
        session.add(UserOrganization(user_id=admin.id, organization_id=organization.id, role=OrganizationRoles.admin))
        session.add(UserOrganization(user_id=member.id, organization_id=organization.id, role=OrganizationRoles.read))
        await session.commit()
    client = clients[1]

    # Act
    response = await client.patch(f"/api/v1/organizations/{organization.id}/members/{member.id}", json={"role": "owner"})

    # Assert
    assert response.status_code == HTTPStatus.FORBIDDEN
    assert response.json() == {"detail": "Owner management permissions required"}
    async with session_scope() as session:
        membership = next(item for item in await organizations.members(session, organization.id) if item.user_id == member.id)
    assert membership.role == OrganizationRoles.read


@pytest.mark.parametrize("caller_role", [OrganizationRoles.read, OrganizationRoles.write, OrganizationRoles.maintain])
async def test_update_organization_member_returns_403_for_regular_member(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    caller_role: OrganizationRoles,
) -> None:
    """Reject member role changes without changing membership audit fields or queueing sync."""
    # Arrange
    owner, regular_member, target_member = users[0], users[1], users[2]
    organization = await create_organization(owner)

    async with session_scope() as session:
        persisted = await session.get(Organization, organization.id)
        assert persisted is not None
        persisted.database_state = DatabaseState.available
        session.add(UserOrganization(user_id=regular_member.id, organization_id=organization.id, role=caller_role))
        session.add(UserOrganization(user_id=target_member.id, organization_id=organization.id, role=OrganizationRoles.read))
        await session.commit()

    # Observe the target's audit state before the protected role transition.
    async with session_scope() as session:
        original = next(item for item in await organizations.members(session, organization.id) if item.user_id == target_member.id)
        original_updated_at = original.updated_at

    client = clients[1]

    # Act
    response = await client.patch(f"/api/v1/organizations/{organization.id}/members/{target_member.id}", json={"role": "admin"})

    # Assert
    assert response.status_code == HTTPStatus.FORBIDDEN
    assert response.json() == {"detail": "Permission required"}
    async with session_scope() as session:
        unchanged = next(item for item in await organizations.members(session, organization.id) if item.user_id == target_member.id)
        assert unchanged.role == OrganizationRoles.read
        assert unchanged.updated_at == original_updated_at
        persisted = await session.get(Organization, organization.id)
        assert persisted is not None
        assert persisted.database_state == DatabaseState.available


# Role checks distinguish absent access from insufficient privilege.
@pytest.mark.parametrize(
    ("caller_role", "expected_detail"),
    [
        pytest.param(None, "Access required", id="non-member"),
        pytest.param(OrganizationRoles.read, "Permission required", id="read-member"),
        pytest.param(OrganizationRoles.write, "Permission required", id="write-member"),
    ],
)
async def test_create_organization_invitation_returns_403_without_maintainer_access(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    captured_mail: AsyncMock,
    caller_role: OrganizationRoles | None,
    expected_detail: str,
) -> None:
    """Reject invitation creation without organization maintenance permissions."""
    # Arrange
    owner, caller, invitee = users
    organization = await create_organization(owner)
    if caller_role is not None:
        async with session_scope() as session:
            session.add(UserOrganization(user_id=caller.id, organization_id=organization.id, role=caller_role))
            await session.commit()

    # Act
    response = await clients[1].post(f"/api/v1/organizations/{organization.id}/invitations", json={"email": invitee.email, "role": "write"})

    # Assert
    assert response.status_code == HTTPStatus.FORBIDDEN
    assert response.json() == {"detail": expected_detail}
    async with session_scope() as session:
        assert await invitations.fetch(session, organization.id) == []
    captured_mail.assert_not_awaited()


async def test_get_organization_members_rejects_anonymous_without_membership_lookup(client: AsyncClient) -> None:
    """Reject unauthenticated organization reads before membership checks."""
    # Act
    response = await client.get(f"/api/v1/organizations/{uuid4()}/members")

    # Assert
    assert response.status_code == HTTPStatus.UNAUTHORIZED
    assert response.json() == {"detail": "Not authenticated"}


async def test_deleted_organization_returns_forbidden_to_former_owner(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """Hide tombstoned organizations behind access checks instead of not-found."""
    # Arrange
    organization = await create_organization(users[0])
    delete_response = await clients[0].delete(f"/api/v1/organizations/{organization.id}")
    assert delete_response.status_code == HTTPStatus.ACCEPTED

    # Act
    members_response = await clients[0].get(f"/api/v1/organizations/{organization.id}/members")
    solutions_response = await clients[0].get(f"/api/v1/organizations/{organization.id}/solutions")

    # Assert
    assert members_response.status_code == HTTPStatus.FORBIDDEN
    assert members_response.json() == {"detail": "Access required"}
    assert solutions_response.status_code == HTTPStatus.FORBIDDEN
    assert solutions_response.json() == {"detail": "Access required"}

    # Prove the tombstone still exists so forbidden does not mask a missing row.
    async with session_scope() as session:
        persisted = await session.get(Organization, organization.id)
        assert persisted is not None
        assert persisted.deleted_at is not None


async def test_create_organization_accepts_long_display_name(clients: tuple[AsyncClient, AsyncClient, AsyncClient]) -> None:
    """Accept display names beyond the former slug length limit."""
    # Arrange
    await create_compute()

    # Act
    response = await clients[0].post("/api/v1/organizations", json={"name": "a" * 70})

    # Assert
    assert response.status_code == HTTPStatus.ACCEPTED
    assert response.json()["name"] == "a" * 70
    async with session_scope() as session:
        organization = await session.get(Organization, UUID(response.json()["id"]))
        assert organization is not None
        assert organization.name == "a" * 70
    operations = await fetch_operations()
    assert len(operations) == 1
    assert operations[0].target_id == organization.id
