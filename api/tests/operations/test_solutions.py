import pytest
import asyncio
import pytest_asyncio
from uuid import UUID, uuid4
from factories import claim_operation, create_solution, fetch_operations, complete_operation, create_organization
from src.utils import jobs
from contextlib import asynccontextmanager
from kr8s.asyncio import Api
from src.utils.s3 import Credentials
from sqlalchemy.orm import selectinload
from src.kubernetes import storage
from src.operations import solutions as solution_operations
from src.utils.jobs import execute
from tests.conftest import RUSTFS_ADMIN_PORT, DatabasePostgres, StorageKubernetes, database_api, reject_provider_construction
from collections.abc import Callable, Awaitable, AsyncGenerator
from kr8s.portforward import LocalPortType
from src.models.types import Image
from src.database.types import attr
from src.models.metadata import LongLinkMetadata
from src.models.statuses import Status
from longlink.permissions import Catalog
from src.database.session import session_scope
from src.database.services import solutions
from src.models.operations import OperationKind, OperationStatus
from src.models.organizations import DatabaseState
from src.database.models.users import User
from src.database.models.computes import ComputeRegistry
from src.database.models.solutions import Revision, Solution
from src.database.models.operations import Operation
from src.database.models.organizations import Organization

pytestmark = pytest.mark.usefixtures("database_runtime")


async def create_ready_organization(owner: User) -> Organization:
    """Create the available database required by Solution lifecycle admission.

    Returns:
        The persisted Organization with an available database.

    """
    # These tests exercise Solution work after Organization database preparation succeeds.
    organization = await create_organization(owner)
    organization.database_state = DatabaseState.available
    async with session_scope() as session:
        session.add(organization)
        await session.commit()
    return organization


async def create_deleted_solution(owner: User) -> tuple[Organization, Solution]:
    """Create one Solution tombstone with assigned infrastructure.

    Returns:
        The owning Organization and its tombstoned Solution.

    """
    # Persist the complete deletion target used by Solution cleanup tests.
    organization = await create_ready_organization(owner)
    solution = await create_solution(organization)
    async with session_scope() as session:
        await solutions.delete(session, solution.id, owner.id)
        await session.commit()

    return organization, solution


async def test_solution_delete_failure_stops_before_provider_credential_cleanup(
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Retain a tombstone when Kubernetes deletion fails before provider cleanup."""
    # Arrange
    owner = users[0]
    _, solution = await create_deleted_solution(owner)
    provider_attempts: list[tuple[object, ...]] = []

    # Complete the Solution deployment operation before deletion.
    setup_operation = await claim_operation()
    assert setup_operation is not None
    assert (setup_operation.kind, setup_operation.target_id) == (OperationKind.solution_deploy, solution.desired_revision_id)
    assert await complete_operation(setup_operation) is True

    claimed = await claim_operation()
    assert claimed is not None
    assert claimed.target_id == solution.id

    async def delete(_client: object, *_args: object) -> None:
        """Raise the Kubernetes deletion failure under test.

        Raises:
            RuntimeError: Always, to interrupt Kubernetes deletion.

        """
        msg = "Kubernetes workload deletion failed"
        raise RuntimeError(msg)

    def unexpected_provider(*args: object, **_kwargs: object) -> object:
        """Record and reject provider construction before Kubernetes deletion completes.

        Raises:
            AssertionError: Always, because providers must wait for Kubernetes deletion.

        """
        provider_attempts.append(args)
        msg = "provider cleanup ran before Kubernetes deletion completed"
        raise AssertionError(msg)

    monkeypatch.setattr(solution_operations.client, "api", database_api)
    monkeypatch.setattr(solution_operations.solution_resources, "delete", delete)
    monkeypatch.setattr(solution_operations.database_resources.postgres, "Postgres", unexpected_provider)

    # Act
    await execute(claimed)

    # Assert
    assert provider_attempts == []
    async with session_scope() as session:
        failed = await session.get(Operation, claimed.id)
        assert failed is not None
        assert failed.status == OperationStatus.failed
        assert failed.failed == "RuntimeError: Kubernetes workload deletion failed"
        retained = await session.get(Solution, solution.id)
    assert retained is not None
    assert retained.deleted_at is not None


async def test_solution_delete_removes_provider_state_and_tombstone(
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Remove the workload, provider state, and tombstone after successful cleanup."""
    # Arrange
    organization, solution = await create_deleted_solution(users[0])
    calls: list[tuple[str, object]] = []

    async with session_scope() as session:
        current = await session.get(Organization, organization.id)
        assert current is not None
        current.database_state = DatabaseState.sleeping
        await session.commit()

    async def wake(_cluster: Api, organization_id: UUID) -> None:
        """Observe PostgreSQL wake before Solution cleanup starts."""
        calls.append(("wake", organization_id))

    async def delete(_client: object, _organization_id: object, solution_id: object) -> None:
        """Record workload removal."""
        calls.append(("workload", solution_id))

    class FakePostgres(DatabasePostgres):
        """Record schema deletion."""

        @staticmethod
        async def delete_solution_schema(_organization_id: object, solution_id: object) -> None:
            """Record schema removal."""
            calls.append(("schema", solution_id))

    class Service:
        """Provide the RustFS Service boundary and observe tunnel cleanup."""

        def __init__(self, name: str, *, namespace: str, api: Api) -> None:
            """Accept the private administration service."""
            assert name == "rustfs-svc"
            assert namespace == "rustfs"
            assert api is not None

        async def refresh(self) -> None:
            """Accept the Service refresh."""

        @staticmethod
        @asynccontextmanager
        async def portforward(port: int, *, local_port: str) -> AsyncGenerator[int, None]:
            """Release the administration tunnel before object removal.

            Yields:
                The controlled RustFS administration port 19000.

            """
            assert port == RUSTFS_ADMIN_PORT
            assert local_port == "auto"
            try:
                yield 19000
            finally:
                calls.append(("admin_closed", solution.id))

    async def revoke(_self: storage.rustfs.RustFS, solution: UUID) -> None:
        """Record credential revocation at the provider boundary."""
        calls.append(("revoke", solution))

    async def delete_prefix(_self: storage.s3.S3, bucket: str, prefix: str) -> None:
        """Record solution file removal from its canonical Organization bucket."""
        assert bucket == f"longlink-{organization.id.hex}"
        calls.append(("prefix", prefix))

    monkeypatch.setattr(solution_operations.client, "api", database_api)
    monkeypatch.setattr(storage, "Service", Service)
    monkeypatch.setattr(solution_operations.solution_resources, "delete", delete)
    monkeypatch.setattr(solution_operations, "Storage", storage.Storage)
    monkeypatch.setattr(storage.rustfs.RustFS, "revoke", revoke)
    monkeypatch.setattr(storage.s3.S3, "delete_prefix", delete_prefix)
    monkeypatch.setattr(solution_operations.database_resources.postgres, "Postgres", FakePostgres)
    monkeypatch.setattr(solution_operations.database_resources, "wake", wake)

    # Act
    await solution_operations.delete(solution.id)

    # Assert
    assert calls == [
        ("wake", organization.id),
        ("workload", solution.id),
        ("schema", solution.id),
        ("revoke", solution.id),
        ("admin_closed", solution.id),
        ("prefix", f"solutions/{solution.id.hex}/"),
    ]
    async with session_scope() as session:
        assert await session.get(Solution, solution.id) is None


@pytest_asyncio.fixture
async def deleted_revision_solution(users: tuple[User, User, User]) -> Solution:
    """Persist a tombstone with distinct desired and deployed immutable releases.

    Returns:
        The committed Solution with both release snapshots loaded.

    """
    owner = users[0]
    organization = await create_ready_organization(owner)
    solution = await create_solution(organization, envs={"KEY": "deployed"}, catalog=Catalog(endpoints=[]))
    metadata = LongLinkMetadata(image=Image("ghcr.io/longlink/dashboard@sha256:pending"), permissions=Catalog(endpoints=[]))
    async with session_scope() as session:
        current = await solutions.access(session, solution.id, owner.id)
        await solutions.deploy(session, current, owner.id, metadata, {"KEY": "desired"}, registry_connection_id=None)
        await solutions.delete(session, solution.id, owner.id)
        await session.commit()

    # Snapshot committed deletion state independently of the command transaction.
    async with session_scope() as session:
        tombstone = await session.get(
            Solution,
            solution.id,
            options=(selectinload(attr(Solution.desired_revision)), selectinload(attr(Solution.deployed_revision))),
        )
        assert tombstone is not None
        assert tombstone.deleted_at is not None
        assert tombstone.deleted_id == owner.id
        assert tombstone.desired_revision_id is not None
        assert tombstone.deployed_revision_id is not None
        assert tombstone.desired_revision_id != tombstone.deployed_revision_id
        assert tombstone.desired_revision is not None
        assert tombstone.deployed_revision is not None
    return tombstone


@pytest.fixture
def solution_cleanup_calls(
    deleted_revision_solution: Solution,
    monkeypatch: pytest.MonkeyPatch,
) -> list[tuple[str, UUID]]:
    """Install successful external cleanup boundaries.

    Returns:
        The observed workload, schema, and storage cleanup calls.

    """
    solution = deleted_revision_solution
    calls: list[tuple[str, UUID]] = []

    async def delete(_client: object, organization_id: UUID, solution_id: UUID) -> None:
        """Complete external workload cleanup before storage fails."""
        assert organization_id == solution.organization_id
        calls.append(("workload", solution_id))

    class Postgres(DatabasePostgres):
        """Complete external schema cleanup without provider I/O."""

        @staticmethod
        async def delete_solution_schema(organization_id: UUID, solution_id: UUID) -> None:
            """Record successful schema cleanup."""
            assert organization_id == solution.organization_id
            calls.append(("schema", solution_id))

    async def delete_storage(_self: StorageKubernetes, organization_id: UUID, solution_id: UUID) -> None:
        """Record successful storage cleanup on retry."""
        assert organization_id == solution.organization_id
        calls.append(("storage", solution_id))

    monkeypatch.setattr(solution_operations.client, "api", database_api)
    monkeypatch.setattr(solution_operations.solution_resources, "delete", delete)
    monkeypatch.setattr(solution_operations.database_resources.postgres, "Postgres", Postgres)
    monkeypatch.setattr(solution_operations, "Storage", StorageKubernetes)
    monkeypatch.setattr(StorageKubernetes, "delete_solution", delete_storage)
    return calls


async def test_solution_delete_storage_failure_preserves_revisions_for_retry(
    deleted_revision_solution: Solution,
    solution_cleanup_calls: list[tuple[str, UUID]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Retain the tombstone and both release pointers until storage cleanup succeeds."""
    # Arrange
    solution = deleted_revision_solution
    calls = solution_cleanup_calls
    failure = RuntimeError("storage cleanup failed")

    async def fail_storage(_self: StorageKubernetes, organization_id: UUID, solution_id: UUID) -> None:
        """Fail only the final external cleanup boundary."""
        assert organization_id == solution.organization_id
        calls.append(("storage", solution_id))
        raise failure

    # Act
    with monkeypatch.context() as storage_failure:
        storage_failure.setattr(StorageKubernetes, "delete_solution", fail_storage)
        with pytest.raises(RuntimeError, match=r"^storage cleanup failed$") as raised:
            await solution_operations.delete(solution.id)

    # Assert
    assert raised.value is failure
    assert calls == [("workload", solution.id), ("schema", solution.id), ("storage", solution.id)]
    async with session_scope() as session:
        retained = await session.get(Solution, solution.id)
        assert retained is not None
        assert retained.deleted_at == solution.deleted_at
        assert retained.deleted_id == solution.deleted_id
        assert retained.desired_revision_id == solution.desired_revision_id
        assert retained.deployed_revision_id == solution.deployed_revision_id
        desired = await session.get(Revision, solution.desired_revision_id)
        assert desired is not None
        assert desired.model_dump() == solution.desired_revision.model_dump()
        deployed = await session.get(Revision, solution.deployed_revision_id)
        assert deployed is not None
        assert solution.deployed_revision is not None
        assert deployed.model_dump() == solution.deployed_revision.model_dump()

    # Retry the real lifecycle after restoring successful external storage cleanup.
    await solution_operations.delete(solution.id)
    assert calls == [
        ("workload", solution.id),
        ("schema", solution.id),
        ("storage", solution.id),
        ("workload", solution.id),
        ("schema", solution.id),
        ("storage", solution.id),
    ]
    async with session_scope() as session:
        assert await session.get(Solution, solution.id) is None
        assert await session.get(Revision, solution.desired_revision_id) is None
        assert await session.get(Revision, solution.deployed_revision_id) is None


@pytest_asyncio.fixture
async def sleeping_solution(users: tuple[User, User, User]) -> Solution:
    """Create a pending Solution whose Organization database needs waking.

    Returns:
        The initial Solution and its loaded Organization.

    """
    organization = await create_ready_organization(users[0])
    solution = await create_solution(organization, envs={"API_KEY": "runtime-secret"})
    async with session_scope() as session:
        current = await session.get(Organization, organization.id)
        assert current is not None
        current.database_state = DatabaseState.sleeping
        await session.commit()
        loaded = await session.get(Solution, solution.id, options=(selectinload(attr(Solution.organization)),))
        assert loaded is not None
    return loaded


@pytest.fixture
def applied_environment() -> dict[str, dict[str, str]]:
    """Capture environments submitted to Kubernetes.

    Returns:
        The latest captured runtime secrets.

    """
    return {}


@pytest.fixture
def database_passwords() -> list[str]:
    """Observe passwords submitted to the external schema provider.

    Returns:
        The generated database passwords.

    """
    return []


@pytest.fixture
def creation_calls(
    sleeping_solution: Solution,
    monkeypatch: pytest.MonkeyPatch,
    applied_environment: dict[str, dict[str, str]],
    database_passwords: list[str],
) -> list[str]:
    """Install deployment boundaries that observe provisioning and tunnel order.

    Returns:
        The external provisioning calls.

    """
    organization = sleeping_solution.organization
    calls: list[str] = []

    async def wake(_cluster: Api, organization_id: UUID) -> None:
        """Observe wake before schema provisioning and deployment."""
        assert organization_id == organization.id
        calls.append("wake")

    class Storage(StorageKubernetes):
        """Observe bucket resolution and authorization around persisted credentials."""

        async def service_account(self, organization: UUID, solution: UUID) -> Credentials:
            """Record credential creation after quota admission.

            Returns:
                The storage fake's generated Solution credentials.

            """
            calls.append("credentials")
            return await super().service_account(organization, solution)

    class FakePostgres(DatabasePostgres):
        """Provide generated schema credentials without contacting PostgreSQL."""

        @staticmethod
        async def solution_schema(_organization_id: object, _solution_id: object, password: str) -> str:
            """Return the generated solution database username.

            Returns:
                The fixed runtime username solution.

            """
            database_passwords.append(password)
            calls.append("schema")
            return "solution"

    class Service(solution_operations.database_resources.Service):
        """Record the database tunnel scope during deployment."""

        @asynccontextmanager
        async def portforward(self, port: int, *, local_port: LocalPortType) -> AsyncGenerator[int]:
            """Release the database tunnel after schema provisioning.

            Yields:
                The configured forwarded database port.

            """
            calls.append("open")
            try:
                async with super().portforward(port, local_port=local_port) as forwarded_port:
                    yield forwarded_port
            finally:
                calls.append("close")

    async def apply(
        _client: object,
        organization_id: object,
        _solution_id: object,
        _image: object,
        secrets: dict[str, str],
        **_kwargs: object,
    ) -> None:
        """Capture the generated runtime environment."""
        assert organization_id == organization.id
        applied_environment["secrets"] = secrets
        calls.append("workload")

    monkeypatch.setattr(solution_operations.database_resources.postgres, "Postgres", FakePostgres)
    monkeypatch.setattr(solution_operations.database_resources, "Service", Service)
    monkeypatch.setattr(solution_operations.client, "api", database_api)
    monkeypatch.setattr(solution_operations.solution_resources, "apply", apply)
    monkeypatch.setattr(solution_operations, "Storage", Storage)
    monkeypatch.setattr(solution_operations.database_resources, "wake", wake)
    return calls


async def test_solution_creation_applies_user_and_managed_environment_values(
    sleeping_solution: Solution,
    creation_calls: list[str],
    applied_environment: dict[str, dict[str, str]],
    database_passwords: list[str],
    users: tuple[User, User, User],
) -> None:
    """Apply credentials and current infrastructure settings on initial deployment."""
    # Arrange
    owner = users[0]
    solution = sleeping_solution
    organization = solution.organization
    calls = creation_calls
    captured = applied_environment

    # Run the actual lifecycle handler with fake external providers.
    assert solution.desired_revision_id is not None
    await solution_operations.deploy(solution.desired_revision_id)

    # User values and generated Platform values share the runtime Secret.
    assert calls == ["wake", "open", "close", "credentials", "open", "schema", "close", "workload"]
    calls.clear()
    assert captured["secrets"]["API_KEY"] == "runtime-secret"
    assert captured["secrets"]["LONGLINK_ENV"] == "production"
    assert captured["secrets"]["LONGLINK_DATABASE_HOST"] == f"database-rw.longlink-database-{organization.id.hex}.svc.cluster.local"
    assert captured["secrets"]["LONGLINK_DATABASE_NAME"] == organization.id.hex
    assert captured["secrets"]["LONGLINK_DATABASE_PASSWORD"] == database_passwords[0]
    assert captured["secrets"]["LONGLINK_DATABASE_PORT"] == "5432"
    assert captured["secrets"]["LONGLINK_DATABASE_USERNAME"] == "solution"
    assert captured["secrets"]["LONGLINK_DATABASE_CERTIFICATE"] == "test-database-ca"
    assert captured["secrets"]["LONGLINK_STORAGE_BUCKET"] == f"longlink-{organization.id.hex}"

    # Inspect persisted state after the runtime deployment completes.
    async with session_scope() as session:
        persisted = await session.get(Solution, solution.id)
    assert persisted is not None
    assert persisted.status == Status.running
    assert not {
        "LONGLINK_ENV",
        "LONGLINK_DATABASE_HOST",
        "LONGLINK_DATABASE_NAME",
        "LONGLINK_DATABASE_PORT",
        "LONGLINK_DATABASE_SCHEMA",
        "LONGLINK_STORAGE_BUCKET",
        "LONGLINK_STORAGE_PREFIX",
        "LONGLINK_STORAGE_REGION",
        "LONGLINK_DATABASE_CERTIFICATE",
        "LONGLINK_STORAGE_CERTIFICATE",
        "LONGLINK_STORAGE_ENDPOINT_URL",
    }.intersection(persisted.secrets)

    # A subsequent revision reuses all generated credentials and stable data identities.
    async with session_scope() as session:
        current = await solutions.access(session, solution.id, owner.id)
        revision = await session.get(Revision, current.desired_revision_id)
        assert revision is not None
        metadata = LongLinkMetadata(image=Image("ghcr.io/longlink/dashboard@sha256:updated"), permissions=Catalog(endpoints=[]))
        await solutions.deploy(
            session,
            current,
            owner.id,
            metadata,
            {**revision.envs, "API_KEY": "replacement"},
            registry_connection_id=revision.registry_connection_id,
        )
        await session.commit()
        revision_id = current.desired_revision_id
    assert revision_id is not None
    await solution_operations.deploy(revision_id)
    assert calls == ["workload"]

    # Updated environment values override retained runtime credentials only where allowed.
    assert captured["secrets"] == {
        "API_KEY": "replacement",
        **persisted.secrets,
        "LONGLINK_ENV": "production",
        "LONGLINK_DATABASE_HOST": f"database-rw.longlink-database-{organization.id.hex}.svc.cluster.local",
        "LONGLINK_DATABASE_NAME": organization.id.hex,
        "LONGLINK_DATABASE_PORT": "5432",
        "LONGLINK_DATABASE_SCHEMA": solution.id.hex,
        "LONGLINK_STORAGE_BUCKET": f"longlink-{organization.id.hex}",
        "LONGLINK_STORAGE_PREFIX": f"solutions/{solution.id.hex}/",
        "LONGLINK_STORAGE_REGION": "us-east-1",
        # Database trust configuration travels with the captured runtime environment.
        "LONGLINK_DATABASE_CERTIFICATE": "test-database-ca",
        "LONGLINK_STORAGE_ENDPOINT_URL": "https://longlink-storage.rustfs.svc:443",
    }
    async with session_scope() as session:
        updated = await session.get(Solution, solution.id)
        assert updated is not None
        assert updated.secrets == persisted.secrets
        assert updated.deployed_revision_id == revision_id


async def test_solution_creation_preserves_schema_failure_before_storage_authorization(
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Keep initial storage credentials unauthorized when SQL provisioning fails."""
    # Arrange
    owner = users[0]
    organization = await create_ready_organization(owner)
    solution = await create_solution(organization, envs={"API_KEY": "runtime-secret"})
    initial_secrets = dict(solution.secrets)
    initial_deployed_revision_id = solution.deployed_revision_id
    initial_desired_revision_id = solution.desired_revision_id
    calls: list[str] = []

    class FailingPostgres(DatabasePostgres):
        """Fail schema provisioning after storage credentials are created."""

        @staticmethod
        async def solution_schema(*_args: object) -> str:
            """Fail the database provisioning step.

            Raises:
                RuntimeError: Always, to interrupt Solution schema provisioning.

            """
            msg = "database unavailable"
            raise RuntimeError(msg)

    monkeypatch.setattr(solution_operations.database_resources.postgres, "Postgres", FailingPostgres)
    monkeypatch.setattr(solution_operations.client, "api", database_api)
    monkeypatch.setattr(solution_operations, "Storage", StorageKubernetes)

    async def service_account(_self: StorageKubernetes, _organization: UUID, _solution: UUID) -> Credentials:
        """Record credential creation at the external boundary.

        Returns:
            Fixed Solution access and secret keys after recording the request.

        """
        calls.append("credentials")
        return Credentials("solution", "generated-secret")

    monkeypatch.setattr(StorageKubernetes, "service_account", service_account)

    # Act and assert
    assert solution.desired_revision_id is not None
    with pytest.raises(RuntimeError, match=r"^database unavailable$"):
        await solution_operations.deploy(solution.desired_revision_id)
    assert calls == ["credentials"]
    async with session_scope() as session:
        persisted = await session.get(Solution, solution.id)
        assert persisted is not None
        assert persisted.secrets == initial_secrets
        assert persisted.deployed_revision_id == initial_deployed_revision_id

        # Interrupted work cannot advance either revision pointer.
        assert persisted.desired_revision_id == initial_desired_revision_id
        assert persisted.status == Status.creating
        revision = await session.get(Revision, initial_desired_revision_id)
        assert revision is not None
        assert revision.deployed_at is None
        assert revision.envs == {"API_KEY": "runtime-secret"}


@pytest.fixture
def persisted_credentials(identity: str | None) -> dict[str, str]:
    """Provide previously generated provider credentials.

    Returns:
        The stable credentials, including an identity secret when already assigned.

    """
    credentials = {
        "LONGLINK_DATABASE_PASSWORD": "persisted-database-password",
        "LONGLINK_DATABASE_USERNAME": "persisted-database-user",
        "LONGLINK_STORAGE_PASSWORD": "persisted-storage-password",
        "LONGLINK_STORAGE_USERNAME": "persisted-storage-user",
    }
    if identity is not None:
        credentials["LONGLINK_IDENTITY_SECRET"] = identity
    return credentials


@pytest_asyncio.fixture
async def retry_solution(
    users: tuple[User, User, User],
    persisted_credentials: dict[str, str],
    identity: str | None,
    storage_certificate: str | None,
) -> Solution:
    """Persist a retry target with stale managed settings and stable credentials.

    Returns:
        The pending Solution with its Organization loaded.

    """
    organization = await create_ready_organization(users[0])
    solution = await create_solution(organization, envs={"API_KEY": "runtime-secret"})
    initial_secrets = {
        **persisted_credentials,
        "LONGLINK_ENV": "production",
        "LONGLINK_STORAGE_BUCKET": organization.id.hex,
        "LONGLINK_DATABASE_HOST": "old-database.example",
        # Retained database credentials must survive a reconciliation replay.
        "LONGLINK_DATABASE_NAME": "old-database",
        "LONGLINK_DATABASE_PORT": "5433",
        "LONGLINK_DATABASE_SCHEMA": "old-schema",
        "LONGLINK_STORAGE_PREFIX": "old-prefix/",
        "LONGLINK_STORAGE_REGION": "old-region",
        "LONGLINK_DATABASE_CERTIFICATE": "old-database-ca",
        "LONGLINK_STORAGE_ENDPOINT_URL": "https://old-storage.example",
        # Existing object-storage trust remains part of the retained runtime credentials.
        "LONGLINK_STORAGE_CERTIFICATE": "old-storage-ca",
    }
    async with session_scope() as session:
        compute = await session.get(ComputeRegistry, organization.compute_id)
        assert compute is not None
        compute.storage_certificate = storage_certificate
        persisted = await session.get(Solution, solution.id)
        assert persisted is not None
        persisted.secrets = dict(initial_secrets)
        persisted.status = Status.creating if identity is None else Status.running
        await session.commit()
        await session.refresh(persisted, attribute_names=["organization"])
    return persisted


@pytest.mark.parametrize(
    ("identity", "storage_certificate"),
    [(None, None), ("persisted-secret", ""), ("persisted-secret", "current-storage-ca")],
    ids=["missing-identity", "empty-storage-certificate", "current-storage-certificate"],
)
async def test_solution_creation_retry_reuses_persisted_runtime_secrets(
    retry_solution: Solution,
    monkeypatch: pytest.MonkeyPatch,
    identity: str | None,
    storage_certificate: str | None,
    persisted_credentials: dict[str, str],
) -> None:
    """Apply a retry without rotating persisted provider credentials."""
    # Arrange
    solution = retry_solution
    organization = solution.organization
    captured: list[dict[str, str]] = []

    def unexpected_provider(*_args: object, **_kwargs: object) -> object:
        """Fail if a retry attempts credential generation.

        Raises:
            AssertionError: Always, because the retry must reuse persisted runtime credentials.

        """
        msg = "retry regenerated provider credentials"
        raise AssertionError(msg)

    async def apply(
        _client: object,
        _organization_id: object,
        _solution_id: object,
        _image: object,
        secrets: dict[str, str],
        **_kwargs: object,
    ) -> None:
        """Capture the persisted runtime environment."""
        captured.append(secrets)

    monkeypatch.setattr(solution_operations.database_resources.postgres, "Postgres", unexpected_provider)
    monkeypatch.setattr(StorageKubernetes, "service_account", unexpected_provider)

    # Control only deployment boundaries while exercising real worker transitions.
    monkeypatch.setattr(solution_operations.client, "api", database_api)
    monkeypatch.setattr(solution_operations.solution_resources, "apply", apply)
    monkeypatch.setattr(solution_operations, "Storage", StorageKubernetes)

    # Act
    assert solution.desired_revision_id is not None
    await solution_operations.deploy(solution.desired_revision_id)

    # Assert
    async with session_scope() as session:
        persisted = await session.get(Solution, solution.id)
        assert persisted is not None
        identity_secret = persisted.secrets["LONGLINK_IDENTITY_SECRET"]
        assert identity_secret
        if identity is not None:
            assert identity_secret == identity

        # Reconciliation preserves generated credentials and the existing identity secret.
        assert persisted.secrets == {**persisted_credentials, "LONGLINK_IDENTITY_SECRET": identity_secret}
        assert persisted.status == Status.running
        assert persisted.deployed_revision_id == solution.desired_revision_id
        revision = await session.get(Revision, solution.desired_revision_id)
        assert revision is not None
        deployed_at = revision.deployed_at
        assert deployed_at is not None
    expected_environment = {
        "API_KEY": "runtime-secret",
        **persisted.secrets,
        "LONGLINK_ENV": "production",
        "LONGLINK_DATABASE_HOST": f"database-rw.longlink-database-{organization.id.hex}.svc.cluster.local",
        "LONGLINK_DATABASE_NAME": organization.id.hex,
        "LONGLINK_DATABASE_PORT": "5432",
        # Reconciliation uses the stable Solution-owned database schema.
        "LONGLINK_DATABASE_SCHEMA": solution.id.hex,
        "LONGLINK_STORAGE_BUCKET": f"longlink-{organization.id.hex}",
        "LONGLINK_STORAGE_PREFIX": f"solutions/{solution.id.hex}/",
        "LONGLINK_STORAGE_REGION": "us-east-1",
        "LONGLINK_DATABASE_CERTIFICATE": "test-database-ca",
        "LONGLINK_STORAGE_ENDPOINT_URL": "https://longlink-storage.rustfs.svc:443",
        **({"LONGLINK_STORAGE_CERTIFICATE": storage_certificate} if storage_certificate else {}),
    }
    assert captured == [expected_environment]

    # Replay the cleaned record without regenerating provider credentials or the identity secret.
    assert solution.desired_revision_id is not None
    await solution_operations.deploy(solution.desired_revision_id)
    assert captured == [expected_environment, expected_environment]
    async with session_scope() as session:
        replayed = await session.get(Solution, solution.id)
        assert replayed is not None
        assert replayed.secrets == persisted.secrets
        revision = await session.get(Revision, solution.desired_revision_id)
        assert revision is not None
        assert revision.deployed_at == deployed_at


async def test_solution_creation_skips_removed_solution_provider_construction(
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Treat a removed solution as an already completed lifecycle target."""
    # Arrange
    _, solution = await create_deleted_solution(users[0])
    reject_provider_construction(
        monkeypatch,
        (solution_operations.database_resources.postgres, "Postgres"),
        (solution_operations.client, "api"),
    )

    # Act
    assert solution.desired_revision_id is not None
    result = await solution_operations.deploy(solution.desired_revision_id)

    # Assert
    assert result is None


async def test_initial_deployment_failure_does_not_schedule_recovery(
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Mark a failed first release without scheduling a nonexistent fallback."""
    # Arrange
    owner = users[0]
    organization = await create_ready_organization(owner)
    solution = await create_solution(
        organization,
        envs={"KEY": "old"},
        runtime_secrets={
            "LONGLINK_DATABASE_PASSWORD": "database-password",
            "LONGLINK_DATABASE_USERNAME": "database-user",
            "LONGLINK_STORAGE_PASSWORD": "storage-password",
            "LONGLINK_STORAGE_USERNAME": "storage-user",
            "LONGLINK_IDENTITY_SECRET": "stable",
        },
    )

    async def apply(_client: object, _organization_id: UUID, _id: UUID, _image: str, _secrets: dict[str, str], **_kwargs: object) -> None:
        """Fail the initial Kubernetes rollout.

        Raises:
            RuntimeError: Always, to model initial rollout failure.

        """
        msg = "rollout failed"
        raise RuntimeError(msg)

    # Run the real queue worker against the controlled rollout boundary.
    monkeypatch.setattr(solution_operations.client, "api", database_api)
    monkeypatch.setattr(solution_operations.solution_resources, "apply", apply)
    initial = await claim_operation()
    assert initial is not None

    # Act
    await execute(initial)

    # Assert
    async with session_scope() as session:
        result = await session.get(Operation, initial.id)
        assert result is not None
        assert result.failed is not None
        current = await session.get(Solution, solution.id, options=(selectinload(attr(Solution.desired_revision)),))
        assert current is not None
        assert current.status == Status.failed
        assert current.deployed_revision_id is None
        assert current.desired_revision.failed

    # Terminal initial failures must not leave deployment commands pending.
    scheduled = await fetch_operations()
    assert all(operation.kind != OperationKind.solution_deploy or operation.finished_at is not None for operation in scheduled)


async def test_shutdown_keeps_deployment_resumable(users: tuple[User, User, User], monkeypatch: pytest.MonkeyPatch) -> None:
    """Resume a cancelled update without marking its revision failed."""
    # Arrange
    owner = users[0]
    organization = await create_ready_organization(owner)
    solution = await create_solution(
        organization,
        envs={"KEY": "old"},
        runtime_secrets={
            "LONGLINK_DATABASE_PASSWORD": "database-password",
            "LONGLINK_DATABASE_USERNAME": "database-user",
            "LONGLINK_STORAGE_PASSWORD": "storage-password",
            "LONGLINK_STORAGE_USERNAME": "storage-user",
            "LONGLINK_IDENTITY_SECRET": "stable",
        },
    )

    async def apply(
        _client: object,
        _organization_id: UUID,
        _id: UUID,
        image: str,
        _secrets: dict[str, str],
        *,
        migrate: bool,
        **_kwargs: object,
    ) -> None:
        """Complete the first rollout and cancel its replacement.

        Raises:
            CancelledError: When the replacement rollout starts.

        """
        if image.endswith("@sha256:new") and migrate:
            raise asyncio.CancelledError

    monkeypatch.setattr(solution_operations.client, "api", database_api)
    monkeypatch.setattr(solution_operations.solution_resources, "apply", apply)

    # Execute the initial immutable snapshot before scheduling its replacement.
    initial = await claim_operation()
    assert initial is not None
    await execute(initial)
    async with session_scope() as session:
        result = await session.get(Operation, initial.id)
        assert result is not None
        assert result.failed is None

    # The replacement image must remain distinct from the initial captured release.
    metadata = LongLinkMetadata(image=Image("ghcr.io/longlink/dashboard@sha256:new"), permissions=Catalog(endpoints=[]))
    async with session_scope() as session:
        current = await solutions.access(session, solution.id, owner.id)
        revision = await session.get(Revision, current.desired_revision_id)
        assert revision is not None
        await solutions.deploy(
            session,
            current,
            owner.id,
            metadata,
            {**revision.envs, "KEY": "new"},
            registry_connection_id=revision.registry_connection_id,
        )
        await session.commit()
        desired_id = current.desired_revision_id
    update = await claim_operation()
    assert update is not None

    # The queued command targets the captured desired revision, not mutable Solution state.
    assert update.target_id == desired_id

    # Act
    with pytest.raises(asyncio.CancelledError):
        await execute(update)

    # Assert
    resumed = await claim_operation()
    assert resumed is not None
    assert resumed.id == update.id
    async with session_scope() as session:
        revision = await session.get(Revision, desired_id)
        assert revision is not None
        assert not revision.failed


@pytest_asyncio.fixture
async def rollout_solution(users: tuple[User, User, User]) -> Solution:
    """Persist an initial release with stable provider credentials.

    Returns:
        The pending Solution with its owning Organization loaded.

    """
    organization = await create_ready_organization(users[0])
    solution = await create_solution(
        organization,
        envs={"KEY": "old"},
        runtime_secrets={
            "LONGLINK_DATABASE_PASSWORD": "database-password",
            "LONGLINK_DATABASE_USERNAME": "database-user",
            "LONGLINK_STORAGE_PASSWORD": "storage-password",
            "LONGLINK_STORAGE_USERNAME": "storage-user",
            "LONGLINK_IDENTITY_SECRET": "stable",
        },
    )
    async with session_scope() as session:
        loaded = await session.get(Solution, solution.id, options=(selectinload(attr(Solution.organization)),))
        assert loaded is not None
    return loaded


class Rollout:
    """Retain external rollout observations across update failure and recovery."""

    def __init__(self, solution: Solution, failure: str) -> None:
        """Configure the rollout failure while preserving successful initial deployment."""
        self.solution = solution
        self.failure = failure
        self.calls: list[tuple[str, dict[str, str], bool]] = []
        self.finalized = asyncio.Event()

    async def apply(
        self,
        _client: object,
        _organization_id: UUID,
        _id: UUID,
        image: str,
        secrets: dict[str, str],
        *,
        migrate: bool,
        **_kwargs: object,
    ) -> None:
        """Capture the exact snapshot and simulate rollout outcomes.

        Raises:
            RuntimeError: For the configured failing rollout snapshot.

        """
        self.calls.append((image, secrets, migrate))
        if image.endswith("@sha256:test") and migrate:
            return

        # Delete through the real lifecycle service while rollout is suspended.
        if self.failure == "deleted_during_rollout":
            async with session_scope() as session:
                assert self.solution.organization.created_id is not None
                await solutions.delete(session, self.solution.id, self.solution.organization.created_id)
                await session.commit()
        if not migrate and self.failure != "restoration":
            return

        # Suspend rollout until the real worker timeout cancels and finalizes it.
        if self.failure == "timeout":
            try:
                await asyncio.Event().wait()
            finally:
                self.finalized.set()
        msg = "rollout failed"
        raise RuntimeError(msg)


@pytest.fixture
def rollout(
    rollout_solution: Solution,
    monkeypatch: pytest.MonkeyPatch,
    failure: str,
    request: pytest.FixtureRequest,
) -> Rollout:
    """Install only the external Kubernetes boundary.

    Returns:
        The rollout provider retained across attempts.

    """
    request.getfixturevalue("database_runtime")
    provider = Rollout(rollout_solution, failure)
    monkeypatch.setattr(solution_operations.client, "api", database_api)
    monkeypatch.setattr(solution_operations.solution_resources, "apply", provider.apply)
    return provider


@pytest_asyncio.fixture
async def pending_update(rollout: Rollout) -> Solution:
    """Complete an initial deployment and persist a distinct replacement.

    Returns:
        The replacement target with its previous successful release loaded.

    """
    solution = rollout.solution
    assert solution.organization.created_id is not None
    # Execute the initial claim before observing replacement recovery.
    initial = await claim_operation()
    assert initial is not None
    await execute(initial)

    # Read the committed worker outcome before checking deployment behavior.
    async with session_scope() as session:
        result = await session.get(Operation, initial.id)
        assert result is not None
        assert result.failed is None
        initial_revision = await session.get(Revision, initial.target_id)
        assert initial_revision is not None
        assert initial_revision.deployed_at is not None

    # Replace only release configuration, leaving credentials and successful identity intact.
    metadata = LongLinkMetadata(image=Image("ghcr.io/longlink/dashboard@sha256:new"), permissions=Catalog(endpoints=[]))
    async with session_scope() as session:
        current = await solutions.access(session, solution.id, solution.organization.created_id)
        revision = await session.get(Revision, current.desired_revision_id)
        assert revision is not None
        await solutions.deploy(
            session,
            current,
            solution.organization.created_id,
            metadata,
            {**revision.envs, "KEY": "new"},
            registry_connection_id=revision.registry_connection_id,
        )
        await session.commit()
        await session.refresh(current, attribute_names=["organization", "deployed_revision", "secrets"])
        assert current.deployed_revision_id == initial.target_id
        assert current.deployed_revision is not None
    return current


@pytest_asyncio.fixture
async def failed_update(pending_update: Solution, rollout: Rollout, monkeypatch: pytest.MonkeyPatch) -> Operation:
    """Execute the replacement failure, including timeout cancellation finalization.

    Returns:
        The committed failed update operation.

    """
    update = await claim_operation()

    # Replacement work targets the requested immutable revision.
    assert update is not None
    assert update.target_id == pending_update.desired_revision_id

    # Act: limit the timeout override to the failing attempt, not recovery work.
    with monkeypatch.context() as timeout:
        if rollout.failure == "timeout":
            timeout.setattr(jobs, "OPERATION_TIMEOUT_SECONDS", 0.5)
        await execute(update)

    # Assert: rollout finalization and the exact persisted timeout precede worker return.
    async with session_scope() as session:
        failed = await session.get(Operation, update.id)
        assert failed is not None
    assert failed.failed is not None
    if rollout.failure == "timeout":
        assert rollout.finalized.is_set()
        assert failed.failed == "Operation timed out after 0.5 seconds"
    return failed


@pytest.mark.parametrize("failure", ["deleted_during_rollout", "deleted_before_recovery"])
@pytest.mark.usefixtures("failed_update")
async def test_deleted_solution_suppresses_failed_update_recovery(pending_update: Solution, rollout: Rollout) -> None:
    """Suppress new recovery requests and already queued recovery after deletion."""
    # Arrange
    solution = pending_update

    # Act
    if rollout.failure == "deleted_before_recovery":
        async with session_scope() as session:
            assert solution.organization.created_id is not None
            await solutions.delete(session, solution.id, solution.organization.created_id)
            await session.commit()

        recovery = await claim_operation()
        assert recovery is not None
        assert recovery.kind == OperationKind.solution_deploy
        await execute(recovery)
        async with session_scope() as session:
            recovered = await session.get(Operation, recovery.id)
            assert recovered is not None
            assert recovered.failed is None

    # Assert
    deletion = await claim_operation()
    assert deletion is not None
    assert deletion.kind == OperationKind.solution_delete
    await complete_operation(deletion)
    assert await claim_operation() is None
    assert [image for image, _, _ in rollout.calls] == [
        "ghcr.io/longlink/dashboard@sha256:test",
        "ghcr.io/longlink/dashboard@sha256:new",
    ]
    async with session_scope() as session:
        current = await session.get(Solution, solution.id, options=(selectinload(attr(Solution.desired_revision)),))
        assert current is not None
        assert current.deleted_at is not None
        assert current.deployed_revision_id == solution.deployed_revision_id
        assert current.desired_revision_id == solution.desired_revision_id
        assert current.desired_revision.failed


@pytest.mark.parametrize("failure", ["error", "timeout", "restoration"])
@pytest.mark.usefixtures("failed_update")
async def test_failed_update_recovery(pending_update: Solution, rollout: Rollout) -> None:
    """Recover the exact last successful release without erasing failed desired history."""
    # Arrange
    solution = pending_update
    organization = solution.organization

    # Assert: failure state is committed before the queued fallback is consumed.
    async with session_scope() as session:
        persisted_solution = await session.get(Solution, solution.id)
        assert persisted_solution is not None
        assert persisted_solution.status == Status.failed
        persisted_revision = await session.get(Revision, solution.desired_revision_id)
        assert persisted_revision is not None
        assert persisted_revision.failed is True

    # Act: consume the exact fallback queued by the failed update.
    recovery = await claim_operation()
    assert recovery is not None
    assert (recovery.kind, recovery.target_id) == (OperationKind.solution_deploy, solution.deployed_revision_id)
    await execute(recovery)

    # Read the committed recovery outcome independently of worker execution.
    async with session_scope() as session:
        restored = await session.get(Operation, recovery.id)
        assert restored is not None
        assert (restored.failed is not None) == (rollout.failure == "restoration")

    # Failed desired/history survives successful fallback; failed fallback cannot claim running.
    async with session_scope() as session:
        current = await session.get(Solution, solution.id, options=(selectinload(attr(Solution.desired_revision)),))
        assert current is not None
        assert current.desired_revision_id == solution.desired_revision_id
        assert current.deployed_revision_id == solution.deployed_revision_id
        assert current.desired_revision.failed
        good = await session.get(Revision, solution.deployed_revision_id)
        assert good is not None
        assert not good.failed
        assert solution.deployed_revision is not None
        assert good.deployed_at == solution.deployed_revision.deployed_at

        # Only failed restoration leaves the Solution unavailable.
        assert current.status == (Status.failed if rollout.failure == "restoration" else Status.running)

        # Failed replacement preserves the last working runtime credentials.
        assert current.secrets == solution.secrets
    assert [image for image, _, _ in rollout.calls] == [
        "ghcr.io/longlink/dashboard@sha256:test",
        "ghcr.io/longlink/dashboard@sha256:new",
        "ghcr.io/longlink/dashboard@sha256:test",
    ]
    assert rollout.calls[-1][1] == {
        "KEY": "old",
        **solution.secrets,
        "LONGLINK_ENV": "production",
        "LONGLINK_DATABASE_HOST": f"database-rw.longlink-database-{organization.id.hex}.svc.cluster.local",
        "LONGLINK_DATABASE_NAME": organization.id.hex,
        "LONGLINK_DATABASE_PORT": "5432",
        "LONGLINK_DATABASE_SCHEMA": solution.id.hex,
        "LONGLINK_STORAGE_BUCKET": f"longlink-{organization.id.hex}",
        # Generated storage credentials remain scoped to the Solution prefix.
        "LONGLINK_STORAGE_PREFIX": f"solutions/{solution.id.hex}/",
        "LONGLINK_STORAGE_REGION": "us-east-1",
        "LONGLINK_DATABASE_CERTIFICATE": "test-database-ca",
        "LONGLINK_STORAGE_ENDPOINT_URL": "https://longlink-storage.rustfs.svc:443",
    }
    assert rollout.calls[-1][2] is False
    assert await claim_operation() is None


async def test_successful_rollout_cannot_publish_after_deletion(users: tuple[User, User, User], monkeypatch: pytest.MonkeyPatch) -> None:
    """Keep deletion authoritative when an in-flight rollout becomes ready."""
    # Start valid deployment work with credentials already provisioned.
    owner = users[0]
    organization = await create_ready_organization(owner)
    solution = await create_solution(
        organization,
        runtime_secrets={
            "LONGLINK_DATABASE_PASSWORD": "database-password",
            "LONGLINK_DATABASE_USERNAME": "database-user",
            "LONGLINK_STORAGE_PASSWORD": "storage-password",
            "LONGLINK_STORAGE_USERNAME": "storage-user",
            "LONGLINK_IDENTITY_SECRET": "stable",
        },
    )
    operation = await claim_operation()
    assert operation is not None

    # Commit deletion at the external rollout boundary before reporting readiness.
    async def apply(
        _client: object,
        _organization: UUID,
        _solution: UUID,
        _image: str,
        _secrets: dict[str, str],
        **_kwargs: object,
    ) -> None:
        """Finish rollout only after its Solution has been tombstoned."""
        async with session_scope() as session:
            await solutions.delete(session, solution.id, owner.id)
            await session.commit()

    monkeypatch.setattr(solution_operations.client, "api", database_api)
    monkeypatch.setattr(solution_operations.solution_resources, "apply", apply)
    await execute(operation)

    # Neither the Solution nor its revision may publish the obsolete success.
    async with session_scope() as session:
        current = await session.get(Solution, solution.id)
        assert current is not None
        assert current.deleted_at is not None
        assert current.deployed_revision_id is None
        assert current.status != Status.running
        revision = await session.get(Revision, operation.target_id)
        assert revision is not None
        assert revision.deployed_at is None
        assert not revision.failed

    # Completing obsolete rollout work must leave deletion queued without redeployment.
    deletion = await claim_operation()
    assert deletion is not None
    assert (deletion.kind, deletion.target_id) == (OperationKind.solution_delete, solution.id)
    assert await complete_operation(deletion) is True
    assert await claim_operation() is None


@pytest_asyncio.fixture
async def queued_solution(users: tuple[User, User, User]) -> Solution:
    """Persist the first of three releases queued during active rollouts.

    Returns:
        The initial Solution with already provisioned credentials.

    """
    organization = await create_ready_organization(users[0])
    solution = await create_solution(
        organization,
        envs={"KEY": "first"},
        runtime_secrets={
            "LONGLINK_DATABASE_PASSWORD": "database-password",
            "LONGLINK_DATABASE_USERNAME": "database-user",
            "LONGLINK_STORAGE_PASSWORD": "storage-password",
            "LONGLINK_STORAGE_USERNAME": "storage-user",
            "LONGLINK_IDENTITY_SECRET": "stable",
        },
    )
    async with session_scope() as session:
        loaded = await session.get(Solution, solution.id, options=(selectinload(attr(Solution.organization)),))
        assert loaded is not None
    return loaded


class QueuedRollout:
    """Queue newer release requests while observing immutable rollout targets."""

    def __init__(self, solution: Solution) -> None:
        """Retain the initial target and subsequent queued revision identities."""
        self.solution = solution
        self.revisions = {"first": solution.desired_revision_id}
        self.applied: list[str] = []

    async def apply(
        self,
        _client: object,
        _organization_id: UUID,
        _id: UUID,
        image: str,
        secrets: dict[str, str],
        *,
        revision_id: UUID,
        **_kwargs: object,
    ) -> None:
        """Capture immutable image and environment pairs."""
        self.applied.append(secrets["KEY"])
        assert (
            image
            == {
                "first": "ghcr.io/longlink/dashboard@sha256:test",
                "second": "ghcr.io/longlink/dashboard@sha256:second",
                "third": "ghcr.io/longlink/dashboard@sha256:third",
            }[secrets["KEY"]]
        )
        assert revision_id == self.revisions[secrets["KEY"]]
        if "third" in self.revisions:
            return
        next_key = "second" if "second" not in self.revisions else "third"
        metadata = LongLinkMetadata(image=Image(f"ghcr.io/longlink/dashboard@sha256:{next_key}"), permissions=Catalog(endpoints=[]))
        assert self.solution.organization.created_id is not None
        async with session_scope() as session:
            current = await solutions.access(session, self.solution.id, self.solution.organization.created_id)
            revision = await session.get(Revision, current.desired_revision_id)
            assert revision is not None
            await solutions.deploy(
                session,
                current,
                self.solution.organization.created_id,
                metadata,
                {**revision.envs, "KEY": next_key},
                registry_connection_id=revision.registry_connection_id,
            )
            await session.commit()
            self.revisions[next_key] = current.desired_revision_id


@pytest.fixture
def queued_rollout(queued_solution: Solution, monkeypatch: pytest.MonkeyPatch) -> QueuedRollout:
    """Install a Kubernetes boundary that submits competing desired revisions.

    Returns:
        The rollout provider and the release identities it observes.

    """
    provider = QueuedRollout(queued_solution)
    monkeypatch.setattr(solution_operations.client, "api", database_api)
    monkeypatch.setattr(solution_operations.solution_resources, "apply", provider.apply)
    return provider


async def test_queued_deployments_keep_exact_targets(queued_solution: Solution, queued_rollout: QueuedRollout) -> None:
    """A newer desired revision cannot change the image or envs of queued work."""
    # Arrange
    solution = queued_solution
    initial = await claim_operation()
    assert initial is not None

    # Act
    await execute(initial)

    # Assert
    async with session_scope() as session:
        current = await session.get(Solution, solution.id)
        assert current is not None
        assert current.deployed_revision_id == initial.target_id
        assert current.desired_revision_id == queued_rollout.revisions["second"]
    second_operation = await claim_operation()
    assert second_operation is not None

    # A newer desired release cannot rewrite the queued second snapshot.
    assert second_operation.target_id == queued_rollout.revisions["second"]
    await execute(second_operation)

    # Read the committed outcome before consuming the next queued deployment.
    async with session_scope() as session:
        completed = await session.get(Operation, second_operation.id)
        assert completed is not None
        assert completed.failed is None
    third_operation = await claim_operation()
    assert third_operation is not None
    assert third_operation.target_id == queued_rollout.revisions["third"]
    await execute(third_operation)

    # Read the final committed outcome before checking deployment order.
    async with session_scope() as session:
        completed = await session.get(Operation, third_operation.id)
        assert completed is not None
        assert completed.failed is None
    assert queued_rollout.applied == ["first", "second", "third"]
    assert await claim_operation() is None
    async with session_scope() as session:
        # Reload the final Solution state after all captured rollouts complete.
        current = await session.get(Solution, solution.id)
        assert current is not None

        # Final reconciliation publishes the latest requested revision.
        assert current.desired_revision_id == current.deployed_revision_id == queued_rollout.revisions["third"]


@pytest.mark.parametrize(
    "operation",
    [pytest.param(solution_operations.deploy, id="deployment"), pytest.param(solution_operations.delete, id="deletion")],
)
@pytest.mark.usefixtures("reset_db")
async def test_solution_lifecycle_skips_missing_target_without_constructing_providers(
    monkeypatch: pytest.MonkeyPatch,
    operation: Callable[[UUID], Awaitable[None]],
) -> None:
    """Treat a missing lifecycle target as an already completed operation."""
    # Arrange
    reject_provider_construction(
        monkeypatch,
        (solution_operations.database_resources.postgres, "Postgres"),
        (solution_operations.client, "api"),
    )

    # Act and assert
    assert await operation(uuid4()) is None


async def test_solution_creation_skips_deployment_when_deleted_before_credential_persistence(
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Do not deploy credentials after the solution is deleted concurrently."""
    # Arrange
    organization = await create_ready_organization(users[0])
    solution = await create_solution(organization)

    class Postgres(DatabasePostgres):
        """Delete the solution after its schema credentials are generated."""

        @staticmethod
        async def solution_schema(*_args: object) -> str:
            """Delete the target before its runtime credentials are persisted.

            Returns:
                The fixed runtime username after concurrently tombstoning the Solution.

            """
            async with session_scope() as session:
                persisted = await session.get(Solution, solution.id)
                assert persisted is not None
                await session.delete(persisted)
                await session.commit()
            return "solution"

    monkeypatch.setattr(solution_operations.database_resources.postgres, "Postgres", Postgres)

    # Replace only cluster and storage boundaries for deletion cleanup.
    monkeypatch.setattr(solution_operations.client, "api", database_api)
    monkeypatch.setattr(solution_operations, "Storage", StorageKubernetes)

    # Act
    assert solution.desired_revision_id is not None
    result = await solution_operations.deploy(solution.desired_revision_id)

    # Assert
    assert result is None
