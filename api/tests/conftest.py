import yaml
import pytest
import shutil
import asyncio
import secrets
import pytest_asyncio
from main import app
from uuid import UUID, uuid4
from httpx2 import Cookies, Response, AsyncClient, ASGITransport
from pwdlib import PasswordHash
from typing import cast
from pathlib import Path
from bootstrap import TEST_PASSWORD
from src.utils import mail, token
from contextlib import AsyncExitStack, asynccontextmanager
from sqlalchemy import create_engine
from kr8s.asyncio import Api
from src.database import session
from src.utils.s3 import Credentials
from src.kubernetes import storage, organizations
from src.kubernetes import databases as database_resources
from collections.abc import AsyncIterator, AsyncGenerator
from src.environments import env
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from src.database.models.base import PlatformModel
from src.database.models.users import User

pytest_plugins = ["containers"]

CONTROLLER_CREDENTIALS = Credentials("controller", secrets.token_urlsafe(32))


class StorageKubernetes:
    """Supply the external storage boundary for Platform lifecycle tests."""

    def __init__(self, compute: object, cluster: object) -> None:
        """Accept the bound Compute registry without opening connections."""

    @staticmethod
    async def controller_credentials(_cluster: object) -> Credentials:
        """Return stable chart-managed credentials without cluster I/O.

        Returns:
            The shared controller credentials for this test process.

        """
        return CONTROLLER_CREDENTIALS

    async def verify(self) -> None:
        """Accept public S3 and private tunnel readiness verification."""

    async def apply(self, organization: UUID, *, quota_bytes: int) -> None:
        """Accept provisioning."""

    # Keep pure bucket naming identical to production while replacing external I/O.
    bucket_name = staticmethod(storage.Storage.bucket_name)

    @staticmethod
    async def service_account(_organization: UUID, _solution: UUID) -> Credentials:
        """Return stable scoped credentials.

        Returns:
            Fixed Solution access and secret keys without creating a storage account.

        """
        return Credentials("solution", "generated-secret")

    async def delete_solution(self, organization: UUID, solution: UUID) -> None:
        """Accept revocation and private-object cleanup without storage I/O."""


async def database_api(_kubeconfig: dict[str, object]) -> Api:
    """Return an opaque API client consumed only by infrastructure fakes.

    Returns:
        An opaque placeholder typed as a Kubernetes API client.

    """
    return cast("Api", object())


class DatabasePostgres:
    """Provide external SQL operations while activity uses real Platform state."""

    def __init__(self, *args: object, **kwargs: object) -> None:
        """Accept the private Organization connection settings."""

    @asynccontextmanager
    async def connection(self, _database: str) -> AsyncGenerator["DatabasePostgres"]:
        """Scope readiness probes to their Organization database.

        Yields:
            This SQL fake for the readiness probe.

        """
        yield self

    @staticmethod
    async def execute(statement: object) -> None:
        """Accept only the readiness probe used by database coordination."""
        assert str(statement) == "SELECT 1"

    async def prepare_organization_database(self, organization: UUID) -> None:
        """Accept Organization database provisioning."""


@pytest_asyncio.fixture(scope="session", loop_scope="session")
async def rendered_chart() -> list[dict]:
    """Render the real Compute chart with fixed gateway and storage addresses.

    Returns:
        The parsed Kubernetes manifests emitted by Helm.

    """
    # Render the production chart with the gateway test's infrastructure settings.
    chart = Path(__file__).parents[2] / "k8s/chart"
    executable = await asyncio.to_thread(shutil.which, "helm")
    if executable is None:
        pytest.fail("Helm is required to render the Compute chart")
    process = await asyncio.create_subprocess_exec(
        executable,
        "template",
        "longlink-compute",
        str(chart),
        "--namespace",
        "longlink-system",
        "--set",
        # Use documentation-only addresses in rendered integration manifests.
        "gateway.address=203.0.113.10",
        "--set",
        "storage.address=203.0.113.11",
        "--set",
        "gatewayAllowedSourceCidr=203.0.113.0/24",
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )

    # Bound rendering and reap the child even when the fixture is cancelled.
    try:
        async with asyncio.timeout(30):
            output, error = await process.communicate()
    finally:
        if process.returncode is None:
            process.kill()
            await process.wait()
    if process.returncode:
        pytest.fail(error.decode())

    # Inspect the Helm-rendered resources, not a second copy of the chart logic.
    return list(yaml.safe_load_all(output))


@pytest.fixture
def database_runtime(monkeypatch: pytest.MonkeyPatch) -> None:
    """Replace only external CNPG and SQL I/O for request and lifecycle tests."""

    class Service:
        """Provide the external database tunnel without Kubernetes I/O."""

        def __init__(self, name: str, *, namespace: str, api: Api) -> None:
            """Accept the database Service lookup."""

        async def refresh(self) -> None:
            """Accept the database Service refresh."""

        @staticmethod
        @asynccontextmanager
        async def portforward(_port: int, **_kwargs: object) -> AsyncGenerator[int]:
            """Supply a local transport port consumed only by the SQL fake.

            Yields:
                The fixed local PostgreSQL tunnel port 15432.

            """
            yield 15432

    async def apply(
        client: object,
        organization: UUID,
        password: str,
        storage_class: str,
        *,
        storage_bytes: int,
        cpu_millicores: int,
        ram_bytes: int,
    ) -> None:
        """Accept Organization cluster provisioning."""

    async def resize(client: object, organization: UUID, *, storage_bytes: int, cpu_millicores: int, ram_bytes: int) -> None:
        """Accept updates to an already-provisioned database."""

    async def boundary(client: object, organization: UUID, *, cpu_millicores: int, ram_bytes: int) -> None:
        """Accept the namespace's external resource-quota reconciliation."""

    async def wait_ready(client: object, organization: UUID) -> None:
        """Accept database readiness verification."""

    async def certificate(_client: object, _organization: UUID) -> str:
        """Return a synthetic certificate consumed only by the SQL fake.

        Returns:
            The fixed test database CA marker.

        """
        return "test-database-ca"

    monkeypatch.setattr("src.kubernetes.client.api", database_api)
    monkeypatch.setattr(database_resources, "Service", Service)
    monkeypatch.setattr(database_resources, "apply", apply)
    monkeypatch.setattr(database_resources, "resize", resize)
    monkeypatch.setattr(organizations, "apply", boundary)
    monkeypatch.setattr(database_resources, "wait_ready", wait_ready)
    monkeypatch.setattr(database_resources, "certificate", certificate)
    monkeypatch.setattr(database_resources.postgres, "Postgres", DatabasePostgres)


UNTRUSTED_ORIGINS: list[str | None] = [None, "", "https://attacker.example"]
"""Untrusted browser origins rejected before mutation or verification."""


def untrusted_origin_headers(client: AsyncClient, origin: str | None) -> dict[str, str]:
    """Build request headers for one untrusted origin case.

    Returns:
        The supplied Origin header, or an empty mapping after removing the client's default origin.

    """
    # Remove the client's trusted default header for the missing-Origin case.
    if origin is None:
        client.headers.pop("origin")

    return {} if origin is None else {"origin": origin}


def assert_origin_rejected(response: Response) -> None:
    """Assert one response was rejected by CSRF protection before mutation."""
    assert response.status_code == 403
    assert response.json() == {"detail": "Origin required"}


def reject_provider_construction(monkeypatch: pytest.MonkeyPatch, *targets: tuple[object, str]) -> None:
    """Fail any provider construction for absent lifecycle targets."""

    # Absent targets must return before opening external provider connections.
    def unexpected_provider(*_args: object) -> object:
        """Reject provider construction for an absent lifecycle target.

        Raises:
            AssertionError: Always, because absent targets must not construct providers.

        """
        msg = "providers must not be constructed"
        raise AssertionError(msg)

    for holder, name in targets:
        monkeypatch.setattr(holder, name, unexpected_provider)


def kubernetes_client() -> Api:
    """Return an opaque Kubernetes API boundary.

    Returns:
        An opaque placeholder consumed by resource fakes without opening a cluster connection.

    """
    # Resource fakes consume this boundary without opening a cluster connection.
    return cast("Api", object())


async def cluster_uid(_api: Api) -> str:
    """Return an independent identity for each registered test cluster.

    Returns:
        A freshly generated cluster UUID as text.

    """
    return str(uuid4())


async def verify_compute_gateway(_cluster: object, _url: str, _certificate: str | None, **_kwargs: object) -> None:
    """Accept inline Compute verification without external Kubernetes I/O."""


async def tls_certificate(_cluster: object, namespace: str, name: str) -> str:
    """Return the requested chart-managed TLS certificate without cluster I/O.

    Returns:
        The fixed certificate marker for the requested gateway or storage Secret.

    """
    # Match the registered Secret coordinates for each infrastructure endpoint.
    return {("knative-serving", "longlink-gateway-tls"): "gateway-certificate", ("rustfs", "longlink-storage-tls"): "storage-certificate"}[
        namespace,
        name,
    ]


async def database_storage_class(_cluster: object) -> str:
    """Return the StorageClass selected from the test Compute cluster.

    Returns:
        The fixed local-path StorageClass name.

    """
    return "local-path"


@pytest.fixture
def compute_runtime(monkeypatch: pytest.MonkeyPatch) -> None:
    """Replace external infrastructure discovery and verification for Compute registration."""
    # Keep provider replacements local to tests that explicitly register Compute infrastructure.
    monkeypatch.setattr("src.kubernetes.client.api", database_api)
    monkeypatch.setattr("src.kubernetes.client.cluster_uid", cluster_uid)
    monkeypatch.setattr("src.kubernetes.tls.certificate", tls_certificate)
    monkeypatch.setattr("src.kubernetes.gateway.verify", verify_compute_gateway)
    monkeypatch.setattr("src.kubernetes.storageclasses.resolve", database_storage_class)
    monkeypatch.setattr("src.kubernetes.storage.Storage.controller_credentials", StorageKubernetes.controller_credentials)
    monkeypatch.setattr("src.kubernetes.storage.Storage.verify", StorageKubernetes.verify)


@pytest.fixture
def captured_mail(monkeypatch: pytest.MonkeyPatch) -> list[tuple[str, str, str, str | None]]:
    """Capture outbound email without sending it through SMTP.

    Returns:
        The mutable list collecting recipient, subject, text, and optional HTML for each delivery.

    """
    # Replace the mail transport at its external-system boundary.
    messages: list[tuple[str, str, str, str | None]] = []

    async def capture(recipient: str, subject: str, text: str, html: str | None = None) -> None:
        """Record one attempted email delivery."""
        messages.append((recipient, subject, text, html))

    monkeypatch.setattr(mail, "send_mail", capture)
    return messages


@pytest.fixture(scope="session")
def database_template(tmp_path_factory: pytest.TempPathFactory) -> Path:
    """Build one closed, empty Platform schema for isolated per-test copies.

    Returns:
        The path to the initialized SQLite template with its engine already disposed.

    """
    # Initialize metadata once without retaining connections to the template database.
    path = tmp_path_factory.mktemp("database") / "empty.db"
    engine = create_engine(f"sqlite:///{path}")
    try:
        PlatformModel.metadata.create_all(engine)
    finally:
        engine.dispose()
    return path


@pytest_asyncio.fixture
async def reset_db(
    database_template: Path,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> AsyncIterator[async_sessionmaker[AsyncSession]]:
    """Create a fresh SQLite database for each requesting test.

    Yields:
        The isolated session factory, disposed after all requesting fixtures finish.

    """
    # Copy only for database-backed tests; never share mutable database files or sessions.
    path = tmp_path / "test.db"
    shutil.copyfile(database_template, path)
    db_url = f"sqlite+aiosqlite:///{path}"
    monkeypatch.setattr(env, "DATABASE_URL", db_url)

    await session.dispose_engine()
    session_factory = session.get_session()

    try:
        # Keep shared test services bound for the complete test lifecycle.
        yield session_factory
    finally:
        await session.dispose_engine()


def create_client(user: User | None = None) -> AsyncClient:
    """Build an in-process API client with optional authentication cookies.

    Returns:
        An ASGI-backed client with the trusted origin and optional signed browser credential.

    """
    # Match the signed browser credential used by authenticated API clients.
    cookies = None
    if user is not None:
        cookies = Cookies()
        cookies.set("longlink_auth", token.create_auth_token(user), domain="testserver.local", path="/")

    headers = {"origin": env.PUBLIC_URL}

    return AsyncClient(
        transport=ASGITransport(app=app),
        base_url="http://testserver",
        cookies=cookies,
        headers=headers,
        follow_redirects=True,
    )


@pytest.fixture(scope="session")
def password_hash() -> str:
    """Hash the shared fixture credential once for the test session.

    Returns:
        The encoded hash of the shared test password.

    """
    return PasswordHash.recommended().hash(TEST_PASSWORD)


@pytest_asyncio.fixture
async def users(reset_db: async_sessionmaker[AsyncSession], password_hash: str) -> tuple[User, User, User]:
    """Create one Platform administrator and two regular Platform users.

    Returns:
        The persisted administrator, regular user, and independent other user, in that order.

    """
    # Persist independent users with the shared session-scoped credential.
    async with reset_db() as db_session:
        platform_administrator = User(
            name="Platform Administrator",
            email="platform-administrator@example.com",
            password=password_hash,
            administrator=True,
        )
        regular_user = User(name="Regular User", email="regular-user@example.com", password=password_hash)
        other_user = User(name="Other User", email="other-user@example.com", password=password_hash)

        # Persist independent Platform users for authenticated fixture clients.
        db_session.add(platform_administrator)
        db_session.add(regular_user)
        db_session.add(other_user)
        await db_session.commit()
        return platform_administrator, regular_user, other_user


@pytest_asyncio.fixture
async def client() -> AsyncIterator[AsyncClient]:
    """Build one unauthenticated API test client.

    Yields:
        The open anonymous ASGI client, closed after the test.

    """
    async with create_client() as test_client:
        yield test_client


@pytest_asyncio.fixture
async def clients(users: tuple[User, User, User]) -> AsyncIterator[tuple[AsyncClient, AsyncClient, AsyncClient]]:
    """Build authenticated clients for the Platform administrator and regular users.

    Yields:
        Open clients for the administrator, regular user, and other user, each with an isolated cookie jar.

    """
    # Give every identity an isolated cookie jar while sharing the in-process application.
    async with AsyncExitStack() as stack:
        clients = [await stack.enter_async_context(create_client(user)) for user in users]
        yield clients[0], clients[1], clients[2]
