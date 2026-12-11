import jwt
import json
import httpx2
import pytest
import asyncio
from uuid import UUID
from types import SimpleNamespace
from fastapi import FastAPI, WebSocket, BackgroundTasks
from longlink import User, identity, permissions
from urllib.parse import quote
from collections.abc import Iterator
from longlink.database import audit
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect
from longlink.database.base import LOCAL_USER_ID, Database
from longlink.utils.settings import Envs
from longlink.middleware.identity import IdentityMiddleware

IDENTITY_SECRET = "test-identity-secret-01234567890"


@pytest.mark.parametrize("role", ["", "Reviewer", "read\n", "a" * 65, None, 1, ["read"], {"name": "read"}])
def test_development_cookie_rejects_malformed_role_before_dispatch(role: object) -> None:
    """Reject malformed local role names at the HTTP identity boundary."""
    # Arrange
    app = FastAPI()
    app.add_middleware(IdentityMiddleware, identity_secret=None, mode="development")
    dispatched = False

    @app.get("/", response_model=bool)
    async def endpoint() -> bool:
        """Record whether an invalid identity reached application code.

        Returns
        -------
        bool
            True if the supposedly rejected request reaches the endpoint.

        """
        nonlocal dispatched
        dispatched = True
        return True

    profile = {"role": role, "user": {"id": str(UUID(int=1)), "name": "Test User", "email": "test@example.com"}}
    client = TestClient(app)
    client.cookies.set("longlink-development-user", quote(json.dumps(profile)))

    # Act
    with client:
        response = client.get("/")

    # Assert
    assert response.status_code == 401
    assert response.json() == {"detail": "Invalid development identity"}
    assert not dispatched


def identity_headers(user_id: UUID) -> dict[str, str]:
    """Build a current Platform identity assertion for middleware admission.

    Returns
    -------
    dict[str, str]
        Identity header carrying a signed assertion for the requested user.

    """
    return {
        "x-longlink-identity": identity.create_identity_token(
            User(id=user_id, name="Test User", email="test@example.com"),
            IDENTITY_SECRET,
            permissions.Access(catalog="a" * 64, endpoints=[]),
        ),
    }


@pytest.mark.parametrize(
    ("secret", "identity_header", "actor_id"),
    [(IDENTITY_SECRET, "invalid-token", str(LOCAL_USER_ID)), ("", None, str(LOCAL_USER_ID)), (IDENTITY_SECRET, "guest", None)],
)
def test_context_middleware_distinguishes_signed_guests_from_untrusted_identity(
    secret: str,
    identity_header: str | None,
    actor_id: str | None,
) -> None:
    """Use the local audit identity only for unsigned callers, never signed guests."""
    # Install the real context middleware around the shared anonymous probe route.
    app = FastAPI()
    app.add_middleware(IdentityMiddleware, identity_secret=secret, mode="testing")

    @app.get("/", response_model=dict[str, str | None])
    async def get_identity() -> dict[str, str | None]:
        """Expose whether the middleware accepted the supplied identity.

        Returns
        -------
        dict[str, str | None]
            Actor identifier admitted by middleware, or None for an anonymous request.

        """
        actor = audit.current_actor.get()
        return {"actor_id": str(actor) if actor is not None else None}

    client = TestClient(app)

    # Arrange
    if identity_header == "guest":
        identity_header = identity.create_identity_token(None, IDENTITY_SECRET, permissions.Access(catalog="a" * 64, endpoints=[]))
    headers = {} if identity_header is None else {"x-longlink-identity": identity_header}
    if not secret:
        headers = identity_headers(UUID("00000000-0000-0000-0000-000000000001"))

    # Act
    with client:
        response = client.get("/", headers=headers)

    # Assert
    assert response.status_code == 200
    assert response.json() == {"actor_id": actor_id}


@pytest.fixture
def production_client() -> Iterator[TestClient]:
    """Provide a production identity boundary with HTTP and WebSocket routes.

    Yields
    ------
    TestClient
        Client with production identity middleware and live HTTP and WebSocket handlers.

    """
    # Install the same production identity boundary used by the Solution application.
    app = FastAPI()
    database = Database(Envs(ENV="testing"))
    app.state.longlink = SimpleNamespace(database=database)
    app.add_middleware(IdentityMiddleware, identity_secret=IDENTITY_SECRET, mode="production")

    @app.get("/views.json", response_model=dict[str, bool])
    async def views() -> dict[str, bool]:
        """Expose whether the request carried a verified user.

        Returns
        -------
        dict[str, bool]
            Authentication state observed inside the request.

        """
        return {"authenticated": audit.current_actor.get() is not None}

    @app.get("/health", response_model=dict[str, bool])
    @app.get("/ready", response_model=dict[str, bool])
    async def probe() -> dict[str, bool]:
        """Provide anonymous liveness and readiness probes.

        Returns
        -------
        dict[str, bool]
            Successful probe result.

        """
        return {"ok": True}

    @app.websocket("/events")
    async def events(socket: WebSocket) -> None:
        """Accept a connection if it bypasses the HTTP identity boundary."""
        await socket.accept()

    # Keep the application lifespan local to each test.
    client = TestClient(app)
    with client:
        try:
            yield client
        finally:
            assert client.portal is not None
            client.portal.call(database.dispose)


# Production requests require a valid assertion signed by the configured Platform.
HTTP_IDENTITY_CASES = [
    pytest.param({}, None, 401, {"detail": "Authentication required"}, id="missing"),
    pytest.param({"x-longlink-identity": "invalid-token"}, None, 401, {"detail": "Authentication required"}, id="malformed"),
    pytest.param({}, "wrong-key", 401, {"detail": "Authentication required"}, id="wrong-key"),
    pytest.param({}, "user", 200, {"authenticated": True}, id="valid"),
    pytest.param({}, "guest", 200, {"authenticated": False}, id="guest"),
]


@pytest.mark.parametrize(("headers", "identity_case", "status", "payload"), HTTP_IDENTITY_CASES)
def test_production_context_requires_signed_http_identity(
    production_client: TestClient,
    headers: dict[str, str],
    identity_case: str | None,
    status: int,
    payload: dict[str, str | bool],
) -> None:
    """Admit protected HTTP requests only with a valid Platform assertion."""
    # Arrange
    if identity_case is not None:
        signing_secret = "wrong-identity-secret-01234567890" if identity_case == "wrong-key" else IDENTITY_SECRET
        user = None if identity_case == "guest" else User(id=UUID(int=1), name="Test User", email="test@example.com")
        access = permissions.Access(catalog="a" * 64, endpoints=[])
        token = identity.create_identity_token(user, signing_secret, access)
        headers = {"x-longlink-identity": token}

    # Act
    response = production_client.get("/views.json", headers=headers)

    # Assert
    assert response.status_code == status
    assert response.json() == payload

    # A verified guest remains anonymous and cannot enter mutation or MCP transports.
    if status == 200 and payload == {"authenticated": False}:
        assert production_client.post("/views.json", headers=headers).status_code == 403
        assert production_client.get("/mcp", headers=headers).status_code == 403


def test_production_context_rejects_signed_identity_without_endpoint_permissions(production_client: TestClient) -> None:
    """Require endpoint permissions even when the Platform signature and user profile are valid."""
    # Arrange
    headers = identity_headers(UUID(int=1))
    payload = jwt.decode(headers["x-longlink-identity"], options={"verify_signature": False})
    del payload["access"]
    headers["x-longlink-identity"] = jwt.encode(payload, IDENTITY_SECRET, algorithm=identity.IDENTITY_TOKEN_ALGORITHM)

    # Act
    response = production_client.get("/views.json", headers=headers)

    # Assert
    assert response.status_code == 401
    assert response.json() == {"detail": "Authentication required"}


@pytest.mark.parametrize("path", ["/health", "/ready"])
def test_production_context_allows_anonymous_probes(production_client: TestClient, path: str) -> None:
    """Allow anonymous liveness and readiness requests."""
    # Act
    response = production_client.get(path)

    # Assert
    assert response.status_code == 200
    assert response.json() == {"ok": True}


@pytest.mark.parametrize("signed", [False, True], ids=["anonymous", "signed"])
def test_production_context_rejects_websockets(production_client: TestClient, *, signed: bool) -> None:
    """Reject WebSockets even when the request carries a valid identity."""
    # Arrange
    headers = identity_headers(UUID("00000000-0000-0000-0000-000000000001")) if signed else {}

    # Act
    with pytest.raises(WebSocketDisconnect) as rejection, production_client.websocket_connect("/events", headers=headers):
        pass

    # Assert
    assert rejection.value.code == 1008


async def test_context_middleware_isolates_concurrent_audit_identities() -> None:
    """Keep audit identities isolated across concurrent handlers and background work."""
    # Arrange
    first_id = UUID("00000000-0000-0000-0000-000000000006")
    second_id = UUID("00000000-0000-0000-0000-000000000007")
    first_outer_id = UUID("00000000-0000-0000-0000-000000000008")
    second_outer_id = UUID("00000000-0000-0000-0000-000000000009")
    both_requests_arrived = asyncio.Barrier(2)
    both_callbacks_arrived = asyncio.Barrier(2)
    background_actors: list[tuple[UUID | None, UUID | None]] = []
    app = FastAPI()
    database = Database(Envs(ENV="testing"))
    app.state.longlink = SimpleNamespace(database=database)
    app.add_middleware(IdentityMiddleware, identity_secret=IDENTITY_SECRET, mode="testing")

    @app.get("/", response_model=dict[str, str | None])
    async def current_user(background_tasks: BackgroundTasks) -> dict[str, str | None]:
        """Return the audit identity after both requests reach the handler.

        Returns
        -------
        dict[str, str | None]
            Current request's actor identifier after concurrent request synchronization.

        """
        # Read each request's identity only after both handlers have arrived.
        await both_requests_arrived.wait()
        user_id = audit.current_actor.get()

        async def record_background_actor() -> None:
            """Record the request's audit actor after both callbacks overlap."""
            await both_callbacks_arrived.wait()
            background_actors.append((user_id, audit.current_actor.get()))

        # Keep background attribution tied to the handler's request identity.
        background_tasks.add_task(record_background_actor)
        return {"user_id": str(user_id) if user_id is not None else None}

    # Send requests in their own coroutine contexts and check restoration there.
    transport = httpx2.ASGITransport(app=app)
    client = httpx2.AsyncClient(transport=transport, base_url="http://test")

    async def request(user_id: UUID, outer_id: UUID) -> httpx2.Response:
        """Verify the middleware restores the caller's actor before returning.

        Returns
        -------
        httpx2.Response
            Completed response after checking the caller's restored audit context.

        """
        # Assert restoration in the same task that executes the ASGI middleware.
        with audit.actor(outer_id):
            response = await client.get("/", headers=identity_headers(user_id))
            assert audit.current_actor.get() == outer_id
            return response

    # Act
    try:
        async with client:
            async with asyncio.timeout(5):
                # Overlap both handlers to exercise task-local identity isolation.
                first_response, second_response = await asyncio.gather(
                    request(first_id, first_outer_id),
                    request(second_id, second_outer_id),
                )
    finally:
        await database.dispose()

    # Assert
    assert first_response.status_code == 200
    assert first_response.json() == {"user_id": str(first_id)}
    assert second_response.status_code == 200
    assert second_response.json() == {"user_id": str(second_id)}
    assert len(background_actors) == 2
    assert (first_id, first_id) in background_actors
    assert (second_id, second_id) in background_actors
