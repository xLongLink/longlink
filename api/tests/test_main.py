import main
import runpy
import pytest
from http import HTTPStatus
from httpx2 import AsyncClient
from pathlib import Path
from sqlmodel import col, select
from factories import add_member, create_compute, create_solution, fetch_operations, create_organization, assert_no_new_operations
from src.utils import images
from sqlalchemy import func
from unittest.mock import AsyncMock
from tests.conftest import UNTRUSTED_ORIGINS, assert_origin_rejected, untrusted_origin_headers
from collections.abc import Callable, Awaitable
from src.models.roles import OrganizationRoles
from fastapi.testclient import TestClient
from src.database.session import session_scope
from src.database.models.users import User
from src.database.models.computes import ComputeRegistry
from src.database.models.solutions import Solution
from src.database.models.association import UserOrganization
from src.database.models.invitations import OrganizationInvitation
from src.database.models.organizations import Organization


async def test_authenticated_solution_update_rejects_untrusted_origin_before_inspection(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Reject cross-origin updates before registry inspection or revision persistence."""
    # Arrange
    organization = await create_organization(users[0])
    solution = await create_solution(organization)
    previous_operations = await fetch_operations()

    monkeypatch.setattr(
        images,
        "required_metadata",
        AsyncMock(side_effect=AssertionError("untrusted solution update must not inspect image metadata")),
    )

    # Act
    response = await clients[0].post(f"/api/v1/solutions/{solution.id}/update", json={}, headers={"origin": "https://attacker.example"})

    # Assert
    assert response.status_code == HTTPStatus.FORBIDDEN
    assert response.json() == {"detail": "Origin required"}
    async with session_scope() as session:
        persisted = await session.get(Solution, solution.id)
    assert persisted is not None
    assert persisted.desired_revision_id == solution.desired_revision_id
    await assert_no_new_operations(previous_operations)


@pytest.mark.parametrize("resource_kind", ["solution", "organization"])
async def test_authenticated_deletion_rejects_untrusted_origin_without_mutation(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    resource_kind: str,
) -> None:
    """Reject cross-origin deletion before tombstoning either resource or queueing cleanup."""
    # Arrange
    organization = await create_organization(users[0])
    resource = await create_solution(organization) if resource_kind == "solution" else organization
    previous_operations = await fetch_operations()

    # Act
    response = await clients[0].delete(f"/api/v1/{resource_kind}s/{resource.id}", headers={"origin": "https://attacker.example"})

    # Assert
    assert response.status_code == HTTPStatus.FORBIDDEN
    assert response.json() == {"detail": "Origin required"}
    async with session_scope() as session:
        persisted = await session.get(type(resource), resource.id)
    assert persisted is not None
    assert persisted.deleted_at is None
    await assert_no_new_operations(previous_operations)


async def test_authenticated_invitation_creation_rejects_untrusted_origin_before_persistence(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    captured_mail: AsyncMock,
) -> None:
    """Reject cross-origin invitations before persistence or mail delivery."""
    # Arrange
    organization = await create_organization(users[0])

    # Act
    response = await clients[0].post(
        f"/api/v1/organizations/{organization.id}/invitations",
        json={"email": users[1].email, "role": "write"},
        headers={"origin": "https://attacker.example"},
    )

    # Assert
    assert response.status_code == HTTPStatus.FORBIDDEN
    assert response.json() == {"detail": "Origin required"}
    async with session_scope() as session:
        assert await session.scalar(select(OrganizationInvitation)) is None
    captured_mail.assert_not_awaited()


async def test_authenticated_member_role_update_rejects_untrusted_origin_without_mutation(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """Reject cross-origin role changes before modifying organization membership."""
    # Arrange
    organization = await create_organization(users[0])
    await add_member(user=users[1], organization=organization, role=OrganizationRoles.write)
    async with session_scope() as session:
        original = await session.get(UserOrganization, (users[1].id, organization.id))
        assert original is not None
        original_updated_at = original.updated_at

    # Act
    response = await clients[0].patch(
        f"/api/v1/organizations/{organization.id}/members/{users[1].id}",
        json={"role": "admin"},
        headers={"origin": "https://attacker.example"},
    )

    # Assert
    assert response.status_code == HTTPStatus.FORBIDDEN
    assert response.json() == {"detail": "Origin required"}
    async with session_scope() as session:
        unchanged = await session.get(UserOrganization, (users[1].id, organization.id))
    assert unchanged is not None
    assert unchanged.role == OrganizationRoles.write
    assert unchanged.updated_at == original_updated_at


@pytest.mark.parametrize("origin", UNTRUSTED_ORIGINS)
async def test_authenticated_organization_creation_rejects_untrusted_origin_before_persistence(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    origin: str | None,
) -> None:
    """Reject unsafe cookie-authenticated writes before the route can persist data."""
    # Arrange
    headers = untrusted_origin_headers(clients[0], origin)

    # Act
    response = await clients[0].post("/api/v1/organizations", json={"name": "acme"}, headers=headers)

    # Assert
    assert_origin_rejected(response)
    async with session_scope() as session:
        result = await session.execute(select(Organization))
        organizations = result.scalars().all()
    assert organizations == []


@pytest.mark.parametrize("origin", UNTRUSTED_ORIGINS)
async def test_authenticated_profile_update_rejects_untrusted_origin_without_mutation(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    origin: str | None,
) -> None:
    """Reject cookie-authenticated profile writes before the route can persist data."""
    # Arrange
    headers = untrusted_origin_headers(clients[0], origin)

    # Act
    response = await clients[0].patch("/api/v1/me", json={"name": "attacker-name"}, headers=headers)

    # Assert
    assert_origin_rejected(response)
    async with session_scope() as session:
        persisted = await session.get(User, users[0].id)
    assert persisted is not None
    assert persisted.name == users[0].name


@pytest.mark.parametrize("origin", [None, "https://attacker.example"])
async def test_authenticated_solution_creation_rejects_untrusted_origin_before_persistence(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    origin: str | None,
) -> None:
    """Reject cookie-authenticated solution writes before the route can persist data."""
    # Arrange
    organization = await create_organization(users[0])
    headers = untrusted_origin_headers(clients[0], origin)

    # Act
    response = await clients[0].post(
        f"/api/v1/organizations/{organization.id}/solutions",
        json={"name": "dashboard", "image": "ghcr.io/longlink/dashboard:latest"},
        headers=headers,
    )

    # Assert
    assert_origin_rejected(response)
    async with session_scope() as session:
        count = await session.scalar(select(func.count()).select_from(Solution).where(col(Solution.organization_id) == organization.id))
    assert count == 0


@pytest.mark.parametrize("origin", UNTRUSTED_ORIGINS)
async def test_authenticated_compute_creation_rejects_untrusted_origin_before_verification(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    monkeypatch: pytest.MonkeyPatch,
    origin: str | None,
) -> None:
    """Reject cookie-authenticated Compute writes before infrastructure construction."""

    # Arrange
    def unexpected_kubernetes(*_args: object, **_kwargs: object) -> None:
        """Fail if an untrusted Compute write reaches infrastructure construction.

        Raises:
            AssertionError: Always, because untrusted browser writes must not construct infrastructure clients.

        """
        msg = "untrusted Compute write must not verify infrastructure"
        raise AssertionError(msg)

    monkeypatch.setattr("src.kubernetes.client.api", unexpected_kubernetes)
    headers = untrusted_origin_headers(clients[0], origin)

    # Act
    response = await clients[0].post(
        "/api/v1/computes",
        json={
            "name": "attacker-compute",
            "gateway_url": "https://gateway.example",
            "database_storage_class": "local-path",
            "storage_endpoint": "https://storage.example",
            "kubeconfig": {
                "clusters": [{"name": "cluster", "cluster": {}}],
                "contexts": [{"name": "context", "context": {"cluster": "cluster", "user": "user"}}],
                "current-context": "context",
                "users": [{"name": "user", "user": {}}],
            },
        },
        headers=headers,
    )

    # Assert
    assert_origin_rejected(response)
    async with session_scope() as session:
        assert await session.scalar(select(ComputeRegistry)) is None
    assert await fetch_operations() == []


@pytest.mark.parametrize("origin", UNTRUSTED_ORIGINS)
async def test_authenticated_compute_deletion_rejects_untrusted_origin_without_mutation(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    origin: str | None,
) -> None:
    """Reject cookie-authenticated Compute deletion before the registry can change."""
    # Arrange
    compute = await create_compute()
    headers = untrusted_origin_headers(clients[0], origin)

    # Act
    response = await clients[0].delete(f"/api/v1/computes/{compute.id}", headers=headers)

    # Assert
    assert_origin_rejected(response)
    async with session_scope() as session:
        assert await session.get(ComputeRegistry, compute.id) is not None


def test_static_sitemap_lists_public_pages() -> None:
    """Serve the public page list directly at the URL advertised to crawlers."""
    # Arrange
    client = TestClient(main.app)

    # Act
    response = client.get("/sitemap.xml")

    # Assert
    assert response.status_code == HTTPStatus.OK
    assert "xml" in response.headers["content-type"]
    assert "https://www.longlink.dev/</loc>" in response.text
    assert "/editor/" not in response.text
    assert "/pricing/" not in response.text
    assert "/explore/" not in response.text
    assert "/solutions/" not in response.text
    assert "/docs/" not in response.text
    assert "/ch/" not in response.text


@pytest.mark.parametrize("path", ["/", "/index.html"])
def test_root_opens_editor_without_login(path: str) -> None:
    """Send visitors directly to the editor while retaining the query string."""
    # Arrange
    client = TestClient(main.app)

    # Act
    response = client.get(f"{path}?organization=example")

    # Assert
    assert response.status_code == HTTPStatus.OK
    assert response.url.path == "/"
    assert response.url.params["organization"] == "example"


def test_editor_loads_without_redirect() -> None:
    """Serve the editor at the root and its workbench assets separately."""
    # Arrange
    client = TestClient(main.app)

    # Act
    page = client.get("/", follow_redirects=False)
    workbench = client.get("/editor/out/workbench/workbench.web.main.internal.js")

    # Assert
    assert page.status_code == HTTPStatus.OK
    assert 'id="root"' in page.text
    assert workbench.status_code == HTTPStatus.OK
    assert "javascript" in workbench.headers["content-type"]


def test_content_hashed_asset_is_cached_as_immutable() -> None:
    """Let browsers keep content-hashed Platform assets without revalidation."""
    # Arrange
    client = TestClient(main.app)
    asset = next((main.static_dir / "assets").glob("main-*.js"))

    # Act
    response = client.get(f"/assets/{asset.name}")

    # Assert
    assert response.status_code == HTTPStatus.OK
    assert response.headers["cache-control"] == "public, max-age=31536000, immutable"


def test_missing_asset_is_not_cached() -> None:
    """Keep a missing asset uncached so a later deployment can provide it."""
    # Arrange
    client = TestClient(main.app)

    # Act
    response = client.get("/assets/missing.js")

    # Assert
    assert response.status_code == HTTPStatus.NOT_FOUND
    assert response.headers["cache-control"] == "no-store"


@pytest.mark.parametrize(
    ("path", "status"),
    [
        ("/auth/register", 200),
        ("/auth/register/", 200),
        ("/auth/unknown", 404),
        ("/admin/users", 200),
        ("/admin/unknown/", 404),
        ("/user/settings", 200),
        ("/user/settings/extra", 404),
        ("/login/", 200),
        ("/editor/", 200),
        ("/docs", 404),
        ("/pricing", 404),
        ("/pricing/", 404),
        ("/docs/api", 404),
        ("/docs/sdk/views/", 404),
        ("/favicon.ico", 200),
        ("/solutions", 404),
        ("/editor/admin/solutions", 404),
        ("/editor/orgs/acme/solutions/orders", 404),
        ("/orgs/acme/settings", 200),
        ("/orgs/acme/settings/", 200),
        ("/orgs/acme/other", 404),
        ("/orgs/a/b/settings", 404),
        ("/explore/companies", 404),
        ("/ch", 404),
        ("/ch/example", 404),
        ("/api/v1/companies", 404),
        ("/api/v1/companies/example", 404),
        ("/api/v1/companies/example/logo", 404),
        ("/explore", 404),
        ("/explore/", 404),
        ("/explore/catalog", 404),
        ("/api/v1/unknown", 404),
        ("/api/unknown", 404),
        ("/assets/missing.js", 404),
        ("/unknown/unknown", 404),
        ("/explore/solutions", 404),
        ("/explore/solutions/", 404),
        ("/explore/solutions/00000000-0000-0000-0000-000000000001", 404),
        ("/explore/solutions/00000000-0000-0000-0000-000000000001/nested/view", 404),
    ],
)
def test_frontend_namespaces_and_retired_public_routes(path: str, status: int) -> None:
    """Serve active frontend routes and reject retired pages."""
    # Arrange
    client = TestClient(main.app)

    # Act
    response = client.get(path)

    # Assert
    assert response.status_code == status
    if path.startswith("/explore/solutions"):
        assert response.headers["x-robots-tag"] == "noindex"


async def test_public_solution_api_without_browser_routes(client: AsyncClient, users: tuple[User, User, User]) -> None:
    """Keep published metadata accessible through the API after retiring browser deep links."""
    # Arrange
    organization = await create_organization(users[0])
    solution = await create_solution(organization)
    path = f"/{organization.id}/{solution.id}"
    async with session_scope() as session:
        persisted = await session.get(Solution, solution.id)
        assert persisted is not None
        persisted.public = True
        await session.commit()

    # Act
    metadata = await client.get(f"/api/v1/public/solutions/{solution.id}")

    # Assert
    assert metadata.status_code == HTTPStatus.OK
    assert metadata.json()["id"] == str(solution.id)
    for suffix in ("", "/", "/nested/view"):
        for method in ("GET", "HEAD"):
            response = await client.request(method, f"{path}{suffix}")
            assert response.status_code == HTTPStatus.NOT_FOUND
            assert response.headers["x-robots-tag"] == "noindex"


def test_main_skips_static_routes_when_web_bundle_is_absent(monkeypatch: pytest.MonkeyPatch) -> None:
    """Construct the API without frontend routes when the bundle is unavailable."""
    # Arrange
    monkeypatch.setattr(Path, "exists", lambda _path: False)

    # Act
    module = runpy.run_path(main.__file__, run_name="main_without_static_bundle")

    # Assert
    app = module["app"]
    assert all(getattr(route, "path", None) != "/" for route in app.routes)


async def test_lifespan_starts_and_stops_background_jobs(monkeypatch: pytest.MonkeyPatch) -> None:
    """Start background jobs without delaying serving and stop them before shared cleanup."""
    # Arrange
    events: list[str] = []

    def dispose_engine() -> None:
        """Record shared database engine disposal."""
        events.append("dispose")

    def dispose_clients() -> None:
        """Record shared Kubernetes transport disposal."""
        events.append("kubernetes dispose")

    def run_background_task(name: str) -> Callable[[], Awaitable[None]]:
        """Return one task that records its startup and lifespan-shutdown cancellation.

        Returns:
            The asynchronous task function recording startup and shutdown cancellation.

        """

        async def background_task() -> None:
            """Record background task startup and cancellation from lifespan shutdown.

            Raises:
                CancelledError: On lifespan shutdown, after recording task cancellation.

            """
            events.append(f"{name} start")
            try:
                await main.asyncio.Event().wait()
            except main.asyncio.CancelledError:
                # Record cancellation before propagating it to the lifespan owner.
                events.append(f"{name} cancel")
                raise

        return background_task

    monkeypatch.setattr(main.env, "STRIPE_SECRET_KEY", "sk_test_lifespan")
    monkeypatch.setattr(main.env, "STRIPE_WEBHOOK_SECRET", "whsec_test_lifespan")
    monkeypatch.setattr(main.jobs, "run_administrator_reconciler", run_background_task("administrator"))
    monkeypatch.setattr(main.jobs, "run_operation_scheduler", run_background_task("scheduler"))
    monkeypatch.setattr(main.invoices, "run", run_background_task("invoices"))
    monkeypatch.setattr(main.hibernation, "run", run_background_task("hibernation"))
    monkeypatch.setattr(main.client, "dispose_clients", AsyncMock(side_effect=dispose_clients))
    monkeypatch.setattr(main, "dispose_engine", AsyncMock(side_effect=dispose_engine))

    # Act
    async with main.lifespan(main.app):
        await main.asyncio.sleep(0)
        events.append("serving")

    # Assert all jobs stop before the shared Kubernetes transport and database pool are disposed.
    assert set(events[:4]) == {"administrator start", "scheduler start", "invoices start", "hibernation start"}
    assert events[4] == "serving"
    assert set(events[5:9]) == {"administrator cancel", "scheduler cancel", "invoices cancel", "hibernation cancel"}
    assert events[9:] == ["kubernetes dispose", "dispose"]
