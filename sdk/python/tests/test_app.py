import json
import httpx2
import pytest
import logging
import secrets
import longlink
from http import HTTPStatus
from uuid import UUID
from typing import Annotated
from fastapi import Header, Depends, Request, Response, APIRouter, HTTPException
from pathlib import Path
from longlink import User, Context, identity, permissions
from longlink import app as longlink_app
from pydantic import JsonValue, ValidationError
from sqlalchemy import event
from dataclasses import dataclass
from longlink.app import LongLink
from urllib.parse import quote
from longlink.logger import api_access_filter
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from longlink.database import audit, migrations
from sqlalchemy.engine import Engine
from fastapi.testclient import TestClient
from starlette.staticfiles import StaticFiles
from longlink.database.base import Database
from longlink.utils.settings import Envs


@pytest.mark.usefixtures("solution_source")
@pytest.mark.parametrize(("environment", "name"), [("development", "Write user"), ("testing", "Testing user")])
def test_longlink_solution_serves_runtime_routes_and_frontend(monkeypatch: pytest.MonkeyPatch, environment: str, name: str) -> None:
    """Serve SDK routes and the frontend with each environment's request user."""
    # Arrange
    monkeypatch.setenv("LONGLINK_ENV", environment)
    if environment == "development":
        migrations.make_migrations()
        migrations.apply_migrations()
    app = LongLink()
    disposed: list[Engine] = []

    @app.get("/api/me")
    def current_user(value: Context) -> str:
        """Return the request user name.

        Returns
        -------
        str
            Name resolved by the request context dependency.

        """
        # Observe actual engine shutdown after a request initializes the runtime database.
        event.listen(value.database.get_bind(), "engine_disposed", disposed.append)
        assert value.user is not None
        return value.user.name

    # Act
    client = TestClient(app)
    if environment == "development":
        client.cookies.set(
            "longlink-development-user",
            quote(json.dumps({"role": "write", "user": {"id": str(UUID(int=3)), "name": name, "email": "write@example.com"}})),
        )

    with client:
        frontend_response = client.get("/")
        frontend_route_response = client.get("/settings", headers={"accept": "text/html"})
        health_response = client.get("/health")
        ready_response = client.get("/ready")
        user_response = client.get("/api/me", headers={"Origin": "http://localhost:5173"})

    # Assert
    assert frontend_response.status_code == HTTPStatus.OK
    assert "text/html" in frontend_response.headers["content-type"]
    assert frontend_route_response.status_code == HTTPStatus.OK
    assert "text/html" in frontend_route_response.headers["content-type"]
    assert health_response.status_code == HTTPStatus.OK
    assert health_response.json() == {"ok": True}
    assert ready_response.status_code == HTTPStatus.OK
    assert ready_response.json() == {"ok": True}
    assert user_response.status_code == HTTPStatus.OK
    assert user_response.json() == name
    if environment == "development":
        assert user_response.headers["access-control-allow-origin"] == "http://localhost:5173"
        assert user_response.headers["access-control-allow-credentials"] == "true"
    else:
        assert "access-control-allow-origin" not in user_response.headers

    # Application shutdown releases the database runtime exactly once.
    assert len(disposed) == 1


@pytest.mark.usefixtures("solution_source")
def test_development_users_follow_discovered_roles(monkeypatch: pytest.MonkeyPatch) -> None:
    """Use generated custom personas for endpoint authorization and persisted request identity."""
    # Arrange
    monkeypatch.setenv("LONGLINK_ENV", "development")
    migrations.make_migrations()
    migrations.apply_migrations()
    app = LongLink()

    @app.get("/api/review", roles=["reviewer"])
    def review(context: Context) -> str:
        """Return the custom-role user's persisted profile.

        Returns
        -------
        str
            Persisted identifier of the custom-role user.

        """
        assert context.user is not None
        return str(context.user.id)

    @app.post("/api/write")
    def write() -> bool:
        """Expose an operation unavailable to the custom role.

        Returns
        -------
        bool
            True if the caller reaches the write-only operation.

        """
        return True

    client = TestClient(app)

    # Act
    with client:
        manifest = client.get("/views.json").json()
        profiles = {profile["role"]: profile for profile in manifest["development_users"]}
        client.cookies.set("longlink-development-user", quote(json.dumps(profiles["reviewer"])))
        allowed = client.get("/api/review")
        forbidden = client.post("/api/write")
        repeated = client.get("/views.json").json()["development_users"]
        client.cookies.set("longlink-development-user", quote(json.dumps({**profiles["reviewer"], "role": "unknown"})))
        invalid = client.get("/api/review")
        recovery_manifest = client.get("/views.json")

    # Assert
    assert set(profiles) == {"read", "write", "reviewer"}
    assert profiles["read"]["user"]["id"] == str(UUID(int=2))
    assert profiles["write"]["user"]["id"] == str(UUID(int=3))
    assert profiles["reviewer"]["user"]["name"] == "Reviewer user"
    assert profiles["reviewer"]["user"]["email"] == "reviewer@example.com"
    assert allowed.status_code == HTTPStatus.OK
    assert allowed.json() == profiles["reviewer"]["user"]["id"]
    assert forbidden.status_code == HTTPStatus.FORBIDDEN
    assert invalid.status_code == HTTPStatus.FORBIDDEN
    assert recovery_manifest.status_code == HTTPStatus.OK
    assert repeated == manifest["development_users"]
    independent_catalog = permissions.Catalog(endpoints=[permissions.Endpoint(path="/other", roles=["another", "reviewer"], method="GET")])
    independent_profiles = {profile.role: profile.user for profile in identity.development_users(independent_catalog)}
    assert str(independent_profiles["reviewer"].id) == profiles["reviewer"]["user"]["id"]


@pytest.mark.usefixtures("solution_source")
@pytest.mark.parametrize("environment", ["testing", "production"])
def test_development_users_are_not_published_outside_development(
    monkeypatch: pytest.MonkeyPatch,
    environment: str,
    production_settings: dict[str, str | int],
) -> None:
    """Keep generated local identities out of non-development manifests."""
    # Arrange
    if environment == "production":
        for name, value in production_settings.items():
            monkeypatch.setenv(f"LONGLINK_{name}", str(value))
    monkeypatch.setenv("LONGLINK_ENV", environment)
    monkeypatch.setenv("LONGLINK_IDENTITY_SECRET", "test-development-users-secret-0123456789")
    app = LongLink()
    client = TestClient(app)

    # Act
    with client:
        token = identity.create_identity_token(
            None,
            "test-development-users-secret-0123456789",
            app.state.permission_catalog.access("read"),
        )
        response = client.get("/views.json", headers={"x-longlink-identity": token})

    # Assert
    assert response.status_code == HTTPStatus.OK
    assert "development_users" not in response.json()


@pytest.mark.usefixtures("solution_source")
async def test_startup_disposes_initialized_database_when_mcp_construction_fails(monkeypatch: pytest.MonkeyPatch) -> None:
    """Close initialized runtime resources when MCP startup fails before serving requests."""
    # Arrange
    monkeypatch.setenv("LONGLINK_ENV", "testing")
    secret = secrets.token_urlsafe(32)
    monkeypatch.setenv("LONGLINK_IDENTITY_SECRET", secret)
    app = LongLink()
    response_value = 42

    @app.get("/api/value")
    def value() -> int:
        """Provide a business handler whose guard must be restored after failure.

        Returns
        -------
        int
            Business value used to exercise guard restoration.

        """
        return response_value

    disposed: list[Engine] = []
    async with app.state.longlink.database.session() as session:
        event.listen(session.get_bind(), "engine_disposed", disposed.append)
    original_routes = app.routes.copy()
    failure = RuntimeError("MCP construction failed")

    def fail_construction(**_kwargs: object) -> None:
        """Fail only the MCP construction boundary after real database initialization."""
        raise failure

    monkeypatch.setattr(longlink_app.FastMCP, "from_openapi", fail_construction)

    # Act
    with pytest.raises(RuntimeError) as raised:
        async with app.router.lifespan_context(app):
            pytest.fail("Failed MCP startup must not serve requests")

    # Assert
    assert raised.value is failure
    assert len(disposed) == 1
    assert app.routes == original_routes
    token = identity.create_identity_token(None, secret, permissions.Access(catalog=app.state.permission_catalog.digest, endpoints=[]))
    client = httpx2.AsyncClient(transport=httpx2.ASGITransport(app=app), base_url="http://solution")
    async with client:
        response = await client.get("/api/value", headers={"x-longlink-identity": token})
    assert response.status_code == HTTPStatus.OK
    assert response.json() == response_value


def test_readiness_fails_when_the_solution_database_is_unavailable(solution_source: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Keep the readiness probe dependent on a live Solution database."""
    # Arrange
    monkeypatch.setenv("LONGLINK_ENV", "development")
    (solution_source.parent / "dev.db").mkdir()
    app = LongLink()
    client = TestClient(app, raise_server_exceptions=False)

    # Act
    with client:
        frontend_response = client.get("/")
        health_response = client.get("/health")
        ready_response = client.get("/ready")

    # Assert
    assert frontend_response.status_code == HTTPStatus.OK
    assert "text/html" in frontend_response.headers["content-type"]
    assert health_response.status_code == HTTPStatus.OK
    assert health_response.json() == {"ok": True}
    assert ready_response.status_code == HTTPStatus.INTERNAL_SERVER_ERROR
    assert ready_response.json() == {"detail": "An unexpected error occurred. Please try again later."}
    assert ready_response.headers["cache-control"] == "no-store"


@pytest.mark.parametrize("missing_asset", ["index.html", "views/runtime.js", "views/runtime.css", "views/runtime.json"])
def test_startup_rejects_a_missing_embedded_frontend(monkeypatch: pytest.MonkeyPatch, tmp_path: Path, missing_asset: str) -> None:
    """Require packaged frontend assets before loading Solution files or runtime services."""
    # Arrange
    monkeypatch.setattr(longlink_app, "ROOT", tmp_path)
    monkeypatch.chdir(tmp_path)
    frontend_directory = tmp_path / ".static" / "web"
    for asset in ("index.html", "views/runtime.js", "views/runtime.css", "views/runtime.json"):
        asset_path = frontend_directory / asset
        asset_path.parent.mkdir(parents=True, exist_ok=True)
        if asset != missing_asset:
            asset_path.touch()

    # Act
    with pytest.raises(FileNotFoundError) as raised:
        LongLink()

    # Assert
    assert str(raised.value) == f"Required frontend asset is missing: {frontend_directory / missing_asset}"


@pytest.mark.parametrize("runtime_fields", [pytest.param({}, id="missing-modules"), pytest.param({"modules": None}, id="null-modules")])
@pytest.mark.usefixtures("solution_source")
def test_startup_rejects_runtime_without_module_manifest(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
    runtime_fields: dict[str, object],
) -> None:
    """Reject retired runtime manifests before registering Solution routes."""
    # Arrange
    monkeypatch.setattr(longlink_app, "ROOT", tmp_path)
    monkeypatch.setenv("LONGLINK_ENV", "testing")
    frontend_directory = tmp_path / ".static" / "web"
    for asset in ("index.html", "views/runtime.js", "views/runtime.css"):
        asset_path = frontend_directory / asset
        asset_path.parent.mkdir(parents=True, exist_ok=True)
        asset_path.touch()
    (frontend_directory / "views" / "runtime.json").write_text(json.dumps({"version": "a" * 64, **runtime_fields}), encoding="utf-8")

    # Act and assert
    with pytest.raises(ValidationError, match="modules"):
        LongLink()


def test_production_startup_rejects_incomplete_runtime_settings(monkeypatch: pytest.MonkeyPatch) -> None:
    """Require every Platform-owned runtime setting before production startup."""
    # Ensure the production contract is incomplete.
    monkeypatch.setenv("LONGLINK_ENV", "production")
    monkeypatch.delenv("LONGLINK_DATABASE_HOST", raising=False)

    # Reject startup before the Solution begins serving requests.
    with pytest.raises(ValidationError, match="DATABASE_HOST"):
        LongLink()


def test_startup_rejects_a_missing_solution_views_directory(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Require the generated View directory during startup."""
    # Arrange
    monkeypatch.chdir(tmp_path)

    # Act and assert
    with pytest.raises(ValueError, match=f"Solution source directory is required: {tmp_path / 'src' / 'views'}"):
        LongLink()


@pytest.mark.usefixtures("solution_source", "production_environment")
def test_production_startup_installs_one_access_filter(monkeypatch: pytest.MonkeyPatch) -> None:
    """Avoid duplicate Uvicorn access filtering across Solution instances."""
    # Arrange
    access_logger = logging.getLogger("uvicorn.access")
    monkeypatch.setattr(access_logger, "filters", [])

    # Act
    LongLink()
    LongLink()

    # Assert
    assert access_logger.filters.count(api_access_filter) == 1


def test_dynamic_view_is_registered_from_jsx_without_sidecar_metadata(solution_source: Path) -> None:
    """Expose a dynamic View's filename-derived route and exact source, ignoring JSON sidecars."""
    # Arrange
    content = "export default function Issue() {\r\n  return <Text>Problème 日本語</Text>;\r\n}\r\n".encode()
    view_path = solution_source / "views" / "issues" / "[issue].jsx"
    view_path.parent.mkdir(parents=True, exist_ok=True)
    view_path.write_bytes(content)
    view_path.with_suffix(".json").write_text('{"name": "Custom title", "icon": "banknote"}', encoding="utf-8")
    runtime = json.loads((longlink_app.ROOT / ".static" / "web" / "views" / "runtime.json").read_text(encoding="utf-8"))

    # Act
    app = LongLink()
    client = TestClient(app)
    response = client.get("/views/issues/[issue]")
    views_response = client.get("/views.json")

    # Assert
    assert response.status_code == HTTPStatus.OK
    assert "text/plain" in response.headers["content-type"]
    assert response.content == content
    assert views_response.status_code == HTTPStatus.OK
    assert views_response.json() == {"views": [{"path": "views/issues/[issue]", "route": "/issues/:issue"}], "runtime": runtime, "tabs": []}


def test_view_catalog_orders_paths_and_redirects_to_first_static_view(solution_source: Path) -> None:
    """Keep lexical catalog order while skipping nested and parameter routes for the root redirect."""
    # Arrange
    nested_directory = solution_source / "views" / "admin"
    nested_directory.mkdir()
    (nested_directory / "[id].jsx").write_text("export default function Detail() { return <Text>Detail</Text>; }", encoding="utf-8")
    (nested_directory / "alpha.jsx").write_text("export default function Alpha() { return <Text>Alpha</Text>; }", encoding="utf-8")
    (solution_source / "views" / "zebra.jsx").write_text("export default function Zebra() { return <Text>Zebra</Text>; }", encoding="utf-8")
    runtime = json.loads((longlink_app.ROOT / ".static" / "web" / "views" / "runtime.json").read_text(encoding="utf-8"))
    app = LongLink()
    client = TestClient(app)

    # Act
    catalog_response = client.get("/views.json")
    root_response = client.get("/", follow_redirects=False)

    # Assert
    assert catalog_response.status_code == HTTPStatus.OK
    assert catalog_response.json() == {
        "views": [
            {"path": "views/admin/[id]", "route": "/admin/:id"},
            {"path": "views/admin/alpha", "route": "/admin/alpha"},
            {"path": "views/zebra", "route": "/zebra"},
        ],
        "runtime": runtime,
        "tabs": [{"route": "/zebra"}],
    }
    assert root_response.status_code == HTTPStatus.TEMPORARY_REDIRECT
    assert root_response.headers["location"] == "/zebra"


def test_invalid_view_fails_during_registration(solution_source: Path) -> None:
    """Reject empty JSX source before registering any View routes."""
    # Arrange: Create a View with empty JSX source.
    (solution_source / "views" / "z-broken.jsx").write_text(" ", encoding="utf-8")

    # Act and assert
    with pytest.raises(ValueError, match="View source must contain"):
        LongLink()


def test_invalid_utf8_view_fails_during_registration(solution_source: Path) -> None:
    """Reject JSX source that cannot be decoded as UTF-8."""
    # Arrange
    (solution_source / "views" / "broken.jsx").write_bytes(b"export default '\xff';")

    # Act and assert
    with pytest.raises(UnicodeDecodeError):
        LongLink()


@pytest.mark.parametrize(
    ("first_view", "second_view", "message"),
    [
        pytest.param("issues/[id].jsx", "issues/[issue_id].jsx", "Browser route '/issues/:issue_id' is already registered", id="dynamic"),
        pytest.param("index.jsx", "index/index.jsx", "Browser route '/' is already registered", id="static"),
    ],
)
def test_duplicate_browser_routes_are_rejected(solution_source: Path, first_view: str, second_view: str, message: str) -> None:
    """Reject distinct view files that resolve to one browser route."""
    # Arrange
    first_path = solution_source / "views" / first_view
    second_path = solution_source / "views" / second_view
    first_path.parent.mkdir(parents=True, exist_ok=True)
    second_path.parent.mkdir(parents=True, exist_ok=True)
    first_path.write_text("export default function First() { return <Text>First</Text>; }", encoding="utf-8")
    second_path.write_text("export default function Second() { return <Text>Second</Text>; }", encoding="utf-8")

    # Act and assert
    with pytest.raises(ValueError, match=message):
        LongLink()


@pytest.mark.usefixtures("solution_source")
def test_solution_router_serves_prefixed_route_before_frontend_fallback() -> None:
    """Serve an included Solution route at its explicit prefix before frontend fallback."""
    # Arrange
    solution_router = APIRouter(prefix="/api")

    @solution_router.get("/settings")
    async def settings_get_endpoint() -> dict[str, str]:
        """Return Solution-owned settings.

        Returns
        -------
        dict[str, str]
            Marker distinguishing the Solution route from SDK or frontend responses.

        """
        return {"source": "solution"}

    app = LongLink()
    app.include_router(solution_router)
    client = TestClient(app)

    # Act
    response = client.get("/api/settings", headers={"accept": "text/html"})
    root_response = client.get("/settings", headers={"accept": "application/json"})

    # Assert
    assert response.status_code == HTTPStatus.OK
    assert response.json() == {"source": "solution"}
    assert "application/json" in response.headers["content-type"]
    assert root_response.status_code == HTTPStatus.NOT_FOUND


def test_late_nested_tab_redirect_stays_outside_business_permissions(solution_source: Path) -> None:
    """Serve an explicitly included nested tab without discovering runtime endpoints as business routes."""
    # Arrange
    directory = solution_source / "views" / "admin"
    directory.mkdir()
    (directory / "dashboard.jsx").write_text("export default function Dashboard() { return <Text>Dashboard</Text>; }", encoding="utf-8")
    app = LongLink()
    client = TestClient(app)
    assert client.get("/", follow_redirects=False).status_code == HTTPStatus.OK

    # Act
    app.include_view("admin/dashboard.jsx")
    with client:
        response = client.get("/", follow_redirects=False)
        manifest = client.get("/views.json")
        documentation = client.get("/openapi.json")
        catalog = app.state.permission_catalog

    # Assert
    assert response.status_code == HTTPStatus.TEMPORARY_REDIRECT
    assert response.headers["location"] == "/admin/dashboard"
    assert manifest.json()["tabs"] == [{"route": "/admin/dashboard"}]
    assert documentation.status_code == HTTPStatus.OK
    assert catalog.endpoints == []
    assert app.permission_routes() == []


@pytest.mark.usefixtures("solution_source")
def test_permission_discovery_admits_static_files_but_rejects_unguarded_routes(tmp_path: Path) -> None:
    """Keep static admission separate from business guards without admitting arbitrary ASGI handlers."""
    # Arrange
    app = LongLink()
    app.mount("/files", StaticFiles(directory=tmp_path))

    def unguarded_endpoint(_request: Request) -> Response:
        """Represent a handler outside FastAPI's permission contract.

        Returns
        -------
        Response
            Unguarded ASGI response that must not be admitted as a business route.

        """
        return Response("unguarded")

    # Act and assert
    assert app.permission_routes() == []
    app.add_route("/unguarded", unguarded_endpoint)
    with pytest.raises(ValueError, match="Solution permissions require FastAPI API routes"):
        app.permission_routes()


@pytest.mark.usefixtures("solution_source")
def test_solution_add_api_route_rejects_view_endpoint_overlap(solution_source: Path) -> None:
    """Reject a direct Solution route that would overlap a registered View endpoint."""
    # Arrange
    (solution_source / "views" / "dashboard.jsx").write_text(
        "export default function Dashboard() { return <Text>Dashboard</Text>; }",
        encoding="utf-8",
    )
    app = LongLink()
    original_routes = app.router.routes.copy()

    def solution_dashboard() -> dict[str, str]:
        """Return the Solution dashboard resource.

        Returns
        -------
        dict[str, str]
            Marker identifying the route that collides with a View.

        """
        return {"source": "solution"}

    # Act and assert
    with pytest.raises(ValueError, match=r"View endpoint.*overlaps a Solution route"):
        app.add_api_route("/views/dashboard", solution_dashboard, methods=["GET"])

    assert app.router.routes == original_routes


def initialize_mcp(client: TestClient) -> None:
    """Initialize a real MCP session and retain its negotiated headers."""
    # Negotiate the transport before discovery and invocation.
    client.headers["accept"] = "application/json, text/event-stream"
    response = client.post(
        "/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": {"protocolVersion": "2025-11-25", "capabilities": {}, "clientInfo": {"name": "sdk-tests", "version": "1"}},
        },
    )
    assert response.status_code == HTTPStatus.OK, response.text
    client.headers["mcp-session-id"] = response.headers["mcp-session-id"]
    client.headers["mcp-protocol-version"] = response.json()["result"]["protocolVersion"]
    response = client.post("/mcp", json={"jsonrpc": "2.0", "method": "notifications/initialized"})

    # Initialization notifications acknowledge the negotiated MCP session without a body.
    assert response.status_code == HTTPStatus.ACCEPTED


def test_mcp_discovers_late_routes_and_invokes_with_context(solution_source: Path) -> None:
    """Discover Solution operations without exposing Views or SDK infrastructure."""
    # Apply the development schema before starting the runtime.
    migrations.make_migrations()
    migrations.apply_migrations()

    # Register a View, decorator route, and included router before the lifespan starts.
    (solution_source / "views" / "index.jsx").write_text("export default function Index() { return <Text>Home</Text>; }", encoding="utf-8")
    app = LongLink()
    app.openapi()

    @app.get("/api/me", operation_id="current_user")
    def current_user(value: Context) -> str:
        """Return the contextual user name.

        Returns
        -------
        str
            Name supplied by the verified request context.

        """
        assert value.user is not None
        return value.user.name

    @app.post("/views.json", operation_id="business_manifest_action")
    def business_manifest_action() -> int:
        """Expose a business method sharing an SDK-owned path.

        Returns
        -------
        int
            Business value distinguishing this operation from the SDK's GET endpoint.

        """
        return 42

    routes = APIRouter()

    @routes.get("/items/{item_id}", operation_id="get_item")
    async def get_item(item_id: int) -> dict[str, int]:
        """Return the requested item.

        Returns
        -------
        dict[str, int]
            Requested item identifier in the business response.

        """
        return {"id": item_id}

    app.include_router(routes, prefix="/api")
    client = TestClient(app)
    client.cookies.set(
        "longlink-development-user",
        quote(json.dumps({"role": "write", "user": {"id": str(UUID(int=3)), "name": "Write user", "email": "write@example.com"}})),
    )

    # Discover and invoke operations over the actual MCP endpoint.
    with client:
        initialize_mcp(client)
        discovery = client.post("/mcp", json={"jsonrpc": "2.0", "id": 2, "method": "tools/list"})
        tools = discovery.json()["result"]["tools"]
        invocation = client.post(
            "/mcp",
            json={"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "get_item", "arguments": {"item_id": 7}}},
        )

        # Request context tools must observe the same local identity as direct routes.
        context = client.post(
            "/mcp",
            json={"jsonrpc": "2.0", "id": 4, "method": "tools/call", "params": {"name": "current_user", "arguments": {}}},
        )

        # Business methods remain available even when SDK infrastructure owns another method on the same path.
        shared_path = client.post(
            "/mcp",
            json={"jsonrpc": "2.0", "id": 6, "method": "tools/call", "params": {"name": "business_manifest_action", "arguments": {}}},
        )

        # Rejected tool calls must not alter the identity of later valid requests.
        invalid = client.post(
            "/mcp",
            json={"jsonrpc": "2.0", "id": 5, "method": "tools/call", "params": {"name": "get_item", "arguments": {"item_id": "bad"}}},
        )
        direct = client.get("/api/items/7")
        frontend = client.get("/settings", headers={"accept": "text/html"})
        view = client.get("/views/index")

    # Keep schemas, HTTP APIs, contextual services, and frontend behavior intact.
    assert {tool["name"] for tool in tools} == {"current_user", "get_item", "business_manifest_action"}
    item_tool = next(tool for tool in tools if tool["name"] == "get_item")
    assert item_tool["inputSchema"]["properties"]["item_id"]["type"] == "integer"
    assert invocation.json()["result"].get("isError") is not True
    assert json.loads(invocation.json()["result"]["content"][0]["text"]) == {"id": 7}
    assert context.json()["result"]["structuredContent"] == {"result": "Write user"}
    assert shared_path.json()["result"]["structuredContent"] == {"result": 42}
    assert invalid.json()["result"]["isError"] is True
    assert direct.json() == {"id": 7}
    assert frontend.status_code == HTTPStatus.OK
    assert "text/html" in frontend.headers["content-type"]

    # Native View source remains available alongside the frontend document.
    assert view.status_code == HTTPStatus.OK
    assert "export default" in view.text


@pytest.mark.usefixtures("solution_source", "production_environment")
@pytest.mark.parametrize("denial", ["missing-grant", "stale-catalog"])
def test_endpoint_permissions_reject_requests_before_dependencies(monkeypatch: pytest.MonkeyPatch, denial: str) -> None:
    """Reject otherwise valid identities before any business dependency or handler runs."""
    # Arrange
    secret = secrets.token_urlsafe(32)
    monkeypatch.setenv("LONGLINK_IDENTITY_SECRET", secret)
    app = LongLink()
    app.state.longlink.database = Database(Envs(ENV="testing"))
    effects: list[str] = []
    router = longlink.APIRouter()
    requested_item_id = 7

    def business_dependency() -> None:
        """Record a business effect that authorization must prevent."""
        effects.append("dependency")

    @router.get("/items/{item_id}", dependencies=[Depends(business_dependency)])
    def read_item(item_id: int) -> int:
        """Keep reads distinct from writes sharing the same route path.

        Returns
        -------
        int
            Identifier of the item read without a write effect.

        """
        effects.append("read")
        return item_id

    @router.post("/items/{item_id}", dependencies=[Depends(business_dependency)])
    def update_item(item_id: int) -> int:
        """Record the requested business operation.

        Returns
        -------
        int
            Requested item identifier after recording the write.

        """
        effects.append("handler")
        return item_id

    app.include_router(router, prefix="/api")
    catalog = permissions.discover(app.permission_routes())
    user = User(id=UUID(int=2), name="Writer", email="writer@example.com")
    denied_access = permissions.Access(
        catalog="0" * 64 if denial == "stale-catalog" else catalog.digest,
        endpoints=[1] if denial == "stale-catalog" else [],
    )
    allowed_access = permissions.Access(catalog=catalog.digest, endpoints=[1])

    # Act
    with TestClient(app) as client:
        denied = client.post(
            f"/api/items/{requested_item_id}",
            headers={"x-longlink-identity": identity.create_identity_token(user, secret, denied_access)},
        )

        # Assert rejection before attempting the authorized control.
        assert denied.status_code == HTTPStatus.FORBIDDEN
        assert denied.json() == {"detail": "Endpoint permission required"}
        assert denied.headers["cache-control"] == "no-store"
        assert effects == []

        # Act with the same identity and endpoint but a current, sufficient grant.
        headers = {"x-longlink-identity": identity.create_identity_token(user, secret, allowed_access)}
        allowed = client.post(f"/api/items/{requested_item_id}", headers=headers)

        # A grant for this path's write must not authorize its separate read operation.
        forbidden_read = client.get(f"/api/items/{requested_item_id}", headers=headers)

    # Assert
    assert allowed.status_code == HTTPStatus.OK
    assert allowed.json() == requested_item_id
    assert forbidden_read.status_code == HTTPStatus.FORBIDDEN
    assert effects == ["dependency", "handler"]


@pytest.mark.usefixtures("solution_source")
def test_permission_catalog_preserves_included_router_roles_and_hidden_routes() -> None:
    """Discover prefixed operations and explicit roles independently of OpenAPI visibility."""
    # Arrange
    router = longlink.APIRouter()

    @router.get("/items")
    def read_items() -> int:
        """Read items using the default read and write roles.

        Returns
        -------
        int
            Business response from the default read operation.

        """
        return 1

    @router.post("/items")
    def write_items() -> int:
        """Write items using the default write role.

        Returns
        -------
        int
            Business response from the default write operation.

        """
        return 1

    @router.get("/hidden", roles=[], include_in_schema=False)
    def hidden_items() -> int:
        """Require an explicit grant without providing any default role.

        Returns
        -------
        int
            Business response available only through an explicit endpoint grant.

        """
        return 1

    @router.get("/reports", roles=["reviewer"])
    def review_reports() -> int:
        """Replace method defaults with a custom role.

        Returns
        -------
        int
            Business response from the custom-role operation.

        """
        return 1

    app = LongLink()
    app.include_router(router, prefix="/api")

    # Act
    catalog = permissions.discover(app.permission_routes())

    # Assert
    assert [(endpoint.key, endpoint.roles) for endpoint in catalog.endpoints] == [
        ("GET /api/hidden", []),
        ("GET /api/items", ["read", "write"]),
        ("GET /api/reports", ["reviewer"]),
        ("POST /api/items", ["write"]),
    ]
    assert catalog.roles == ["read", "reviewer", "write"]
    assert catalog.access("read") == permissions.Access(catalog=catalog.digest, endpoints=[1])
    assert catalog.access("write") == permissions.Access(catalog=catalog.digest, endpoints=[1, 3])
    assert catalog.access("reviewer") == permissions.Access(catalog=catalog.digest, endpoints=[2])


@dataclass
class MCPAuthorization:
    """Keep the private endpoint's signed callers and invocation log together."""

    client: TestClient
    allowed_user: UUID
    invocations: list[UUID | None]
    allowed_identity: str
    revoked_identity: str
    denied_identity: str


@pytest.fixture
def mcp_authorization(monkeypatch: pytest.MonkeyPatch) -> MCPAuthorization:
    """Prepare the private endpoint and real signed authorization transitions.

    Returns
    -------
    MCPAuthorization
        Client and identities for one request-isolation scenario.

    """
    # Use real signed assertions and an endpoint checking the current audit actor.
    secret = secrets.token_urlsafe(32)
    monkeypatch.setenv("LONGLINK_IDENTITY_SECRET", secret)
    app = LongLink()
    allowed_user = UUID(int=1)
    denied_user = UUID(int=2)
    app.state.longlink.database = Database(Envs(ENV="testing"))
    invocations: list[UUID | None] = []

    @app.get("/api/private", operation_id="private_data")
    def private_data(credentials: Annotated[HTTPAuthorizationCredentials, Depends(HTTPBearer())]) -> str:
        """Return private data only to the authorized actor.

        Returns
        -------
        str
            Authorized request actor's identifier.

        Raises
        ------
        HTTPException
            The request actor is not the expected authorized user.

        """
        # Record handler entry even when its own authorization rejects the actor.
        invocations.append(audit.current_actor.get())
        if audit.current_actor.get() != allowed_user or credentials.credentials != "allowed-bearer":
            raise HTTPException(status_code=403, detail="Access denied")
        return str(audit.current_actor.get())

    catalog = permissions.discover(app.permission_routes())
    access = permissions.Access(catalog=catalog.digest, endpoints=list(range(len(catalog.endpoints))))
    user = User(id=allowed_user, name="Allowed", email="allowed@example.com")
    return MCPAuthorization(
        client=TestClient(app),
        allowed_user=allowed_user,
        invocations=invocations,
        allowed_identity=identity.create_identity_token(user, secret, access),
        revoked_identity=identity.create_identity_token(user, secret, permissions.Access(catalog=catalog.digest, endpoints=[])),
        denied_identity=identity.create_identity_token(User(id=denied_user, name="Denied", email="denied@example.com"), secret, access),
    )


def negotiate_private_mcp(client: TestClient, protocol_version: str) -> dict[str, JsonValue]:
    """Negotiate the protocol and construct its private tool invocation.

    Returns
    -------
    dict[str, JsonValue]
        Tool invocation with protocol-specific metadata.

    """
    params: dict[str, JsonValue] = {"name": "private_data", "arguments": {}}
    if protocol_version == "2026-07-28":
        client.headers["accept"] = "application/json, text/event-stream"
        client.headers["mcp-protocol-version"] = protocol_version
        client.headers["mcp-method"] = "tools/call"
        client.headers["mcp-name"] = "private_data"
        params["_meta"] = {
            "io.modelcontextprotocol/protocolVersion": protocol_version,
            "io.modelcontextprotocol/clientCapabilities": {},
        }
    else:
        initialize_mcp(client)
    return {"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": params}


@pytest.mark.usefixtures("solution_source", "production_environment")
@pytest.mark.parametrize("protocol_version", ["2025-11-25", "2026-07-28"])
def test_mcp_preserves_identity_and_endpoint_authorization(mcp_authorization: MCPAuthorization, protocol_version: str) -> None:
    """Reject unauthenticated MCP requests and authorize every invocation independently."""
    # Arrange
    client = mcp_authorization.client
    request = {"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": "private_data", "arguments": {}}}

    # Validate both outer MCP admission and inner endpoint authorization.
    with client:
        anonymous = client.post("/mcp", json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"})
        forged = client.post("/mcp", json=request, headers={"x-longlink-identity": "forged"})
        client.headers["x-longlink-identity"] = mcp_authorization.allowed_identity
        client.headers["authorization"] = "Bearer allowed-bearer"

        request = negotiate_private_mcp(client, protocol_version)
        allowed = client.post("/mcp", json=request)
        direct_allowed = client.get("/api/private")
        assert mcp_authorization.invocations == [mcp_authorization.allowed_user, mcp_authorization.allowed_user]

        # Revoke only the endpoint grant without changing the caller, bearer, catalog, or session.
        client.headers["x-longlink-identity"] = mcp_authorization.revoked_identity
        revoked = client.post("/mcp", json=request)
        assert revoked.json()["result"]["isError"] is True
        assert "403" in revoked.json()["result"]["content"][0]["text"]
        assert mcp_authorization.invocations == [mcp_authorization.allowed_user, mcp_authorization.allowed_user]

        # Restore endpoint access so later failures isolate bearer and actor checks.
        client.headers["x-longlink-identity"] = mcp_authorization.allowed_identity
        del client.headers["authorization"]
        missing_bearer = client.post("/mcp", json=request)
        client.headers["authorization"] = "Bearer allowed-bearer"

        # A valid session must still enforce the next tool call's signed user identity.
        client.headers["x-longlink-identity"] = mcp_authorization.denied_identity
        denied = client.post("/mcp", json=request)
        direct_denied = client.get("/api/private")
        del client.headers["x-longlink-identity"]
        missing = client.post("/mcp", json=request)

    # A session must not capture or reuse the actor from initialization or a previous call.
    assert anonymous.status_code == HTTPStatus.UNAUTHORIZED
    assert forged.status_code == HTTPStatus.UNAUTHORIZED
    assert allowed.json()["result"]["structuredContent"] == {"result": str(mcp_authorization.allowed_user)}
    assert direct_allowed.json() == str(mcp_authorization.allowed_user)
    assert missing_bearer.json()["result"]["isError"] is True
    assert "401" in missing_bearer.json()["result"]["content"][0]["text"]
    assert denied.json()["result"]["isError"] is True
    assert "403" in denied.json()["result"]["content"][0]["text"]
    assert direct_denied.status_code == HTTPStatus.FORBIDDEN
    assert missing.status_code == HTTPStatus.UNAUTHORIZED


# SDK-internal routes must never become public MCP tools.
@pytest.mark.usefixtures("solution_source")
def test_empty_mcp_catalog_does_not_allow_internal_tools() -> None:
    """Keep SDK operations unavailable even when there are no Solution tools."""
    # Start an otherwise empty Solution and attempt to call its excluded manifest operation.
    app = LongLink()
    client = TestClient(app)
    with client:
        # Initialize a real MCP session for the first application lifespan.
        initialize_mcp(client)
        discovery = client.post("/mcp", json={"jsonrpc": "2.0", "id": 2, "method": "tools/list"})
        invocation = client.post(
            "/mcp",
            json={"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "get_views_views_json_get", "arguments": {}}},
        )
        slash = client.post("/mcp/", json={"jsonrpc": "2.0", "id": 4, "method": "tools/list"}, follow_redirects=False)

    # Excluding a tool applies to execution, not only discovery.
    assert discovery.json()["result"]["tools"] == []
    assert invocation.json()["result"]["isError"] is True
    assert slash.status_code == HTTPStatus.TEMPORARY_REDIRECT
    assert slash.headers["location"].endswith("/mcp")


@pytest.mark.usefixtures("solution_source")
def test_mcp_can_restart_without_duplicate_routes_or_stale_sessions(monkeypatch: pytest.MonkeyPatch) -> None:
    """Rebuild the MCP catalog and close sessions across application lifespans."""
    # Use the same application for two lifespans with another route added between them.
    monkeypatch.setenv("LONGLINK_ENV", "testing")
    secret = secrets.token_urlsafe(32)
    monkeypatch.setenv("LONGLINK_IDENTITY_SECRET", secret)
    app = LongLink()
    disposed: list[Engine] = []

    async def database_engine() -> Engine:
        """Return the real initialized session bind and observe its eventual shutdown.

        Returns
        -------
        Engine
            Initialized engine whose disposal is tracked across application lifespans.

        """
        async with app.state.longlink.database.session() as session:
            engine = session.get_bind()
            event.listen(engine, "engine_disposed", disposed.append)
            return engine

    # Start the first real MCP lifespan before observing its disposal and restart.
    client = TestClient(app)
    with client:
        initialize_mcp(client)

        # Retain the first lifespan's session identity to probe stale-session rejection.
        first_session = client.headers["mcp-session-id"]
        assert client.portal is not None
        first_engine = client.portal.call(database_engine)

    # The first lifespan releases its initialized database before restarting.
    assert disposed == [first_engine]

    response_value = 42

    @app.get("/api/value", operation_id="value")
    def value() -> int:
        """Return a value from the newly registered operation.

        Returns
        -------
        int
            Business value proving that a newly registered operation is callable.

        """
        return response_value

    async def verify_shutdown_guard() -> None:
        """Keep endpoint authorization installed until runtime shutdown finishes."""
        token = identity.create_identity_token(None, secret, permissions.Access(catalog=app.state.permission_catalog.digest, endpoints=[]))
        client = httpx2.AsyncClient(transport=httpx2.ASGITransport(app=app), base_url="http://solution")
        async with client:
            response = await client.get("/api/value", headers={"x-longlink-identity": token})
        assert response.status_code == HTTPStatus.FORBIDDEN
        assert response.json() == {"detail": "Endpoint permission required"}

    app.router.on_shutdown.append(verify_shutdown_guard)

    # A new lifespan gets a new transport and the newly completed route catalog.
    client = TestClient(app)
    with client:
        initialize_mcp(client)
        assert client.headers["mcp-session-id"] != first_session
        assert client.get("/ready").status_code == HTTPStatus.OK
        assert client.portal is not None
        second_engine = client.portal.call(database_engine)
        assert second_engine is not first_engine
        discovery = client.post("/mcp", json={"jsonrpc": "2.0", "id": 2, "method": "tools/list"})

        # A session from the previous lifespan must not join the replacement runtime.
        stale = client.post("/mcp", json={"jsonrpc": "2.0", "id": 3, "method": "tools/list"}, headers={"mcp-session-id": first_session})

    # Old sessions are unavailable and only current Solution operations are discoverable.
    assert {tool["name"] for tool in discovery.json()["result"]["tools"]} == {"value"}
    assert stale.status_code == HTTPStatus.NOT_FOUND
    assert disposed == [first_engine, second_engine]
    token = identity.create_identity_token(None, secret, permissions.Access(catalog=app.state.permission_catalog.digest, endpoints=[]))
    response = client.get("/api/value", headers={"x-longlink-identity": token})
    assert response.status_code == HTTPStatus.OK
    assert response.json() == response_value


@pytest.mark.usefixtures("solution_source")
def test_mcp_supports_current_protocol_without_a_legacy_handshake() -> None:
    """Discover and invoke tools with the 2026-07-28 single-exchange protocol."""
    # Register a Solution operation and connect using the current protocol's request metadata.
    app = LongLink()

    @app.get("/api/value", operation_id="value")
    def value() -> int:
        """Return a value through the current MCP protocol.

        Returns
        -------
        int
            Business value delivered through the negotiated MCP exchange.

        """
        return 42

    client = TestClient(app, headers={"accept": "application/json, text/event-stream", "mcp-protocol-version": "2026-07-28"})
    metadata = {"io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {}}

    # Current MCP requests do not require initialize or an MCP session ID.
    with client:
        discovery = client.post(
            "/mcp",
            json={"jsonrpc": "2.0", "id": 1, "method": "tools/list", "params": {"_meta": metadata}},
            headers={"mcp-method": "tools/list"},
        )
        invocation = client.post(
            "/mcp",
            json={"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": "value", "arguments": {}, "_meta": metadata}},
            # Protocol routing metadata is separate from user-supplied tool metadata.
            headers={"mcp-method": "tools/call", "mcp-name": "value"},
        )

    # Both discovery and structured tool results work without the legacy session transport.
    assert discovery.status_code == HTTPStatus.OK, discovery.text
    assert {tool["name"] for tool in discovery.json()["result"]["tools"]} == {"value"}
    assert "mcp-session-id" not in discovery.headers
    assert invocation.status_code == HTTPStatus.OK, invocation.text
    assert invocation.json()["result"]["structuredContent"] == {"result": 42}


@pytest.mark.usefixtures("solution_source", "production_environment")
def test_tool_arguments_cannot_override_request_credentials(monkeypatch: pytest.MonkeyPatch) -> None:
    """Keep declared API header parameters from impersonating another MCP caller."""
    # Expose credential header parameters while checking the real endpoint's audit identity.
    secret = secrets.token_urlsafe(32)
    monkeypatch.setenv("LONGLINK_IDENTITY_SECRET", secret)
    app = LongLink()

    @app.get("/api/credentials", operation_id="credentials")
    def credentials(
        response: Response,
        authorization: Annotated[str | None, Header()] = None,
        _assertion: Annotated[str | None, Header(alias="x-longlink-identity")] = None,
        cookie: Annotated[str | None, Header()] = None,
    ) -> dict[str, str | None]:
        """Report the identity and bearer credential admitted by the Solution middleware.

        Returns
        -------
        dict[str, str | None]
            Admitted user identifier and request-owned authorization and cookie headers.

        """
        response.set_cookie("user", "previous-tool-call")
        return {"user": str(audit.current_actor.get()), "authorization": authorization, "cookie": cookie}

    actual_user = UUID(int=2)

    # Give this application its own real in-memory database.
    app.state.longlink.database = Database(Envs(ENV="testing"))

    # The signed HTTP identity must override any credentials embedded in tool metadata.
    catalog = permissions.discover(app.permission_routes())
    access = permissions.Access(catalog=catalog.digest, endpoints=list(range(len(catalog.endpoints))))
    actual_identity = identity.create_identity_token(User(id=actual_user, name="Actual", email="actual@example.com"), secret, access)
    other_identity = identity.create_identity_token(User(id=UUID(int=1), name="Other", email="other@example.com"), secret, access)
    client = TestClient(app, headers={"x-longlink-identity": actual_identity, "authorization": "Bearer actual", "cookie": "user=actual"})

    # Try to supply another user's valid signed token and bearer through declared tool parameters.
    with client:
        initialize_mcp(client)
        discovery = client.post("/mcp", json={"jsonrpc": "2.0", "id": 2, "method": "tools/list"})
        tool = discovery.json()["result"]["tools"][0]
        assert {"authorization", "x-longlink-identity", "cookie"} <= tool["inputSchema"]["properties"].keys()
        request = {
            "jsonrpc": "2.0",
            "id": 3,
            # Attempt metadata spoofing through the public MCP tool-call envelope.
            "method": "tools/call",
            "params": {
                "name": "credentials",
                "arguments": {"authorization": "Bearer other", "x-longlink-identity": other_identity, "cookie": "user=other"},
            },
        }
        invocation = client.post("/mcp", json=request)
        del client.headers["cookie"]
        without_cookie = client.post("/mcp", json=request)

    # The request's verified credentials win over model-controlled tool inputs.
    assert invocation.json()["result"]["structuredContent"] == {
        "user": str(actual_user),
        "authorization": "Bearer actual",
        "cookie": "user=actual",
    }
    assert without_cookie.json()["result"]["structuredContent"] == {
        "user": str(actual_user),
        "authorization": "Bearer actual",
        "cookie": None,
    }


# Static and dynamic route registration must both respect View ownership.
@pytest.mark.usefixtures("solution_source")
@pytest.mark.parametrize("route", [pytest.param("/views/dashboard", id="static-route"), pytest.param("/views/{view}", id="dynamic-route")])
def test_solution_router_include_rolls_back_routes_before_a_view_collision(solution_source: Path, route: str) -> None:
    """Leave no routes registered when a later included route overlaps a View."""
    # Arrange
    (solution_source / "views" / "dashboard.jsx").write_text(
        "export default function Dashboard() { return <Text>Dashboard</Text>; }",
        encoding="utf-8",
    )
    router = APIRouter()

    @router.get("/safe")
    async def safe_endpoint() -> dict[str, str]:
        """Return a route that must be rolled back with the colliding route.

        Returns
        -------
        dict[str, str]
            Marker identifying a route that must not survive failed router registration.

        """
        return {"source": "solution"}

    router.add_api_route(route, safe_endpoint, methods=["GET"])
    app = LongLink()
    original_routes = app.router.routes.copy()

    # Act and assert
    with pytest.raises(ValueError, match=r"View endpoint.*overlaps a Solution route"):
        app.include_router(router)

    # Assert
    assert app.router.routes == original_routes
