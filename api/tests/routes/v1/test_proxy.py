import ssl
import httpx2
import pytest
import asyncio
import pytest_asyncio
from http import HTTPStatus
from uuid import UUID
from types import SimpleNamespace
from httpx2 import AsyncClient
from fastapi import Request
from datetime import UTC, datetime, timedelta
from longlink import identity
from pydantic import ValidationError
from factories import create_compute, create_solution, create_organization
from contextlib import AsyncExitStack, asynccontextmanager
from kr8s.asyncio import Api
from src.routes.v1 import proxy as proxy_routes
from tests.conftest import UNTRUSTED_ORIGINS, assert_origin_rejected, untrusted_origin_headers
from collections.abc import Callable, Sequence, Awaitable, AsyncIterator, AsyncGenerator
from src.models.roles import OrganizationRoles
from src.models.statuses import Status
from longlink.permissions import Catalog, Endpoint
from src.database.session import session_scope
from sqlalchemy.ext.asyncio import AsyncSession
from src.models.organizations import DatabaseState
from src.database.models.users import User
from src.database.models.computes import ComputeRegistry
from src.database.models.solutions import Revision, Solution
from src.database.models.association import UserOrganization
from src.database.models.permissions import PermissionCatalog, SolutionMemberAccess
from src.database.models.organizations import Organization


class GatewayStream(httpx2.AsyncByteStream):
    """Provide controllable upstream body streaming and observable cleanup."""

    def __init__(self, chunks: Sequence[bytes], error: Exception | None = None, on_close: Callable[[], None] = lambda: None) -> None:
        """Store the upstream body chunks and cleanup callback."""
        # Configure only the external body stream, leaving response behavior to HTTPX.
        self._chunks = chunks
        self._error = error
        self.on_close = on_close

    async def __aiter__(self) -> AsyncGenerator[bytes, None]:
        """Stream the configured upstream body, optionally failed.

        Yields:
            Each configured upstream body chunk before any injected stream failure.

        """
        # Preserve lazy streaming so failure tests observe partial response bodies.
        for chunk in self._chunks:
            yield chunk

        if self._error is not None:
            raise self._error

    async def aclose(self) -> None:
        """Record the gateway stream's release."""
        # Observe cleanup through the real response's close lifecycle.
        self.on_close()


def make_upstream(
    status_code: int,
    headers: dict[str, str],
    body: bytes | Sequence[bytes] = b"",
    *,
    error: Exception | None = None,
    on_close: Callable[[], None] = lambda: None,
) -> httpx2.Response:
    """Build a real upstream response with a controllable asynchronous body.

    Returns:
        The HTTP response backed by the controlled body stream.

    """
    # Accept a single body for the common case without hiding the chunked stream.
    chunks = [body] if isinstance(body, bytes) else list(body)

    stream = GatewayStream(chunks, error=error, on_close=on_close)

    return httpx2.Response(status_code, headers=headers, stream=stream)


def fake_gateway_request(response: httpx2.Response) -> Callable[..., Awaitable[httpx2.Response]]:
    """Return one gateway request handler that serves a fixed response.

    Returns:
        An asynchronous handler returning the supplied upstream response.

    """

    async def request(*_args: object, **_kwargs: object) -> httpx2.Response:
        """Return the configured gateway response.

        Returns:
            The supplied upstream HTTP response.

        """
        return response

    return request


def reject_gateway_access(monkeypatch: pytest.MonkeyPatch) -> None:
    """Fail the test if a rejected request reaches the gateway boundary."""

    # Rejected requests must return before opening the compute transport.
    def unexpected_gateway(*_args: object, **_kwargs: object) -> object:
        """Fail if a rejected request reaches the gateway boundary.

        Raises:
            AssertionError: Always, because rejected requests must not open the gateway transport.

        """
        msg = "Gateway client must not be constructed"
        raise AssertionError(msg)

    monkeypatch.setattr(httpx2.AsyncHTTPTransport, "handle_async_request", unexpected_gateway)


async def create_running_solution(user: User) -> tuple[Solution, ComputeRegistry]:
    """Create one Solution with the running state required for gateway tests.

    Returns:
        The running Solution and its assigned compute registry.

    """
    # Arrange an assignable gateway target and its running Solution.
    compute = await create_compute()
    organization = await create_organization(user, compute=compute)

    # Persist a deployed catalog and explicit creator access before proxy admission.
    solution = await create_solution(
        organization,
        catalog=Catalog(endpoints=[]),
        runtime_secrets={"LONGLINK_IDENTITY_SECRET": "test-identity-secret-01234567890"},
    )
    solution.status = Status.running
    async with session_scope() as session:
        # Persist the runtime target before sending requests through the proxy.
        organization.database_state = DatabaseState.available
        session.add(organization)
        session.add(solution)
        await session.commit()

    return solution, compute


@pytest.mark.parametrize("entry", ["member", "public", "mcp"])
@pytest.mark.usefixtures("database_runtime")
async def test_proxy_wakes_before_forwarding_and_resets_inactivity(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
    entry: str,
) -> None:
    """Wake admitted member, public, and MCP traffic before any gateway I/O."""
    # Arrange
    solution, _ = await create_running_solution(users[0])
    inactive_at = datetime.now(UTC).replace(microsecond=0) - timedelta(days=4)
    async with session_scope() as session:
        organization = await session.get(Organization, solution.organization_id)
        assert organization is not None
        organization.last_active_at = inactive_at
        organization.database_state = DatabaseState.sleeping
        current = await session.get(Solution, solution.id)
        assert current is not None
        if entry == "public":
            current.public = True
        await session.commit()
    wakes: list[UUID] = []

    async def wake(_cluster: Api, organization_id: UUID) -> None:
        """Observe database wake at the Kubernetes boundary."""
        wakes.append(organization_id)

    async def send(_transport: object, _request: httpx2.Request) -> httpx2.Response:
        """Return a lazy external gateway stream.

        Returns:
            A successful text response streaming first and second chunks.

        """
        assert wakes == [solution.organization_id]
        async with session_scope() as session:
            current = await session.get(Organization, solution.organization_id)
            assert current is not None
            assert current.database_state == DatabaseState.available
            assert current.last_active_at > inactive_at
        return make_upstream(200, {"content-type": "text/plain"}, [b"first", b"second"])

    monkeypatch.setattr(proxy_routes.hibernation.database_resources, "wake", wake)
    monkeypatch.setattr(httpx2.AsyncHTTPTransport, "handle_async_request", send)
    prefix = "/api/v1/public/solutions" if entry == "public" else "/api/v1/solutions"
    path = "mcp" if entry == "mcp" else "data"

    # Act
    denied = await clients[1].get(f"/api/v1/solutions/{solution.id}/proxy/{path}")

    # Assert
    assert denied.status_code == HTTPStatus.FORBIDDEN
    assert wakes == []
    async with session_scope() as session:
        current = await session.get(Organization, solution.organization_id)
        assert current is not None
        assert current.last_active_at == inactive_at

    # Act
    response = await clients[0].get(f"{prefix}/{solution.id}/proxy/{path}")

    # Assert
    assert response.status_code == HTTPStatus.OK
    assert response.content == b"firstsecond"
    assert wakes == [solution.organization_id]


@pytest_asyncio.fixture
async def signed_proxy(
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
    upstream_status: int,
) -> tuple[Solution, dict[str, object]]:
    """Capture signed upstream requests and observe response cleanup.

    Returns:
        The running Solution and requests observed at the network boundary.

    """
    user = users[0]
    solution, _ = await create_running_solution(user)
    captured: dict[str, object] = {}

    async def send(_transport: object, request: httpx2.Request) -> httpx2.Response:
        """Record the actual signed HTTP request and return a safe response.

        Returns:
            The configured text response with a provider cookie that must not reach the browser.

        """
        assert request.headers["host"] == f"solution-{solution.id}.longlink-compute-{solution.organization_id.hex}.svc.cluster.local"
        captured["method"] = request.method
        captured["url"] = str(request.url)
        captured["content"] = await request.aread()
        captured["content_type"] = request.headers.get("content-type")
        captured["has_content_type"] = "content-type" in request.headers
        principal, access = identity.identity_token_data(request.headers["x-longlink-identity"], "test-identity-secret-01234567890")
        captured["user_id"] = str(principal.id) if principal is not None else None
        captured["access"] = access

        def close() -> None:
            """Record upstream response cleanup."""
            captured["close_count"] = 1

        return make_upstream(upstream_status, {"content-type": "text/plain", "set-cookie": "ignored=1"}, b"proxied", on_close=close)

    monkeypatch.setattr(httpx2.AsyncHTTPTransport, "handle_async_request", send)
    return solution, captured


@pytest.mark.parametrize(("request_content_type", "upstream_status"), [("text/plain", 201), (None, 200)])
async def test_solution_proxy_forwards_safe_content(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    signed_proxy: tuple[Solution, dict[str, object]],
    request_content_type: str | None,
    upstream_status: int,
) -> None:
    """Forward authenticated content while stripping cookies and closing the upstream."""
    # Arrange
    solution, captured = signed_proxy
    client = clients[0]

    # Act
    response = await client.post(
        f"/api/v1/solutions/{solution.id}/proxy/anything?answer=42",
        content=b"payload",
        headers={"content-type": request_content_type} if request_content_type is not None else {},
    )

    # Assert
    assert response.status_code == upstream_status
    assert response.text == "proxied"
    assert response.headers["cache-control"] == "no-store"
    assert response.headers["content-type"] == "text/plain"
    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["content-security-policy"] == (
        "sandbox; default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
    )
    assert "set-cookie" not in response.headers
    assert captured.get("close_count") == 1

    # Proxying preserves method and URL while owning upstream cleanup.
    assert captured.get("method") == "POST"
    assert captured.get("url") == "https://gateway.example/anything?answer=42"
    assert captured.get("content") == b"payload"
    assert captured.get("user_id") == str(users[0].id)
    assert captured["content_type"] == request_content_type
    assert captured["has_content_type"] is (request_content_type is not None)


@pytest.mark.parametrize("upstream_status", [200, 201])
async def test_public_solution_proxy_uses_anonymous_safe_grants(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    signed_proxy: tuple[Solution, dict[str, object]],
    upstream_status: int,
) -> None:
    """Apply publication changes to the same browser without leaking its signed identity."""
    # Arrange
    solution, captured = signed_proxy
    client = clients[0]

    # Act and Assert
    # A logged-in maintainer using the public viewer still receives only anonymous safe read grants.
    catalog = Catalog(
        endpoints=[
            Endpoint(path="/anything", method="GET", roles=["read"]),
            Endpoint(path="/private", method="GET", roles=["write"]),
            Endpoint(path="/anything", method="POST", roles=["read"]),
        ],
    )
    async with session_scope() as session:
        record = await session.get(PermissionCatalog, solution.deployed_revision_id)
        assert record is not None
        record.catalog = catalog.model_dump(mode="json")
        await session.commit()
    assert (await client.get(f"/api/v1/public/solutions/{solution.id}/proxy/anything")).status_code == HTTPStatus.NOT_FOUND
    published = await client.patch(f"/api/v1/solutions/{solution.id}/visibility", json={"public": True})
    assert published.status_code == HTTPStatus.OK
    response = await client.get(f"/api/v1/public/solutions/{solution.id}/proxy/anything")
    assert response.status_code == upstream_status
    assert captured["user_id"] is None
    assert captured["access"] == catalog.access("read").model_copy(update={"endpoints": [0]})
    assert (await client.post(f"/api/v1/public/solutions/{solution.id}/proxy/anything")).status_code == HTTPStatus.FORBIDDEN
    assert (await client.get(f"/api/v1/public/solutions/{solution.id}/proxy/mcp")).status_code == HTTPStatus.FORBIDDEN
    await client.patch(f"/api/v1/solutions/{solution.id}/visibility", json={"public": False})
    assert (await client.get(f"/api/v1/public/solutions/{solution.id}/proxy/anything")).status_code == HTTPStatus.NOT_FOUND


async def test_solution_proxy_strips_credential_headers_and_pins_gateway_tls(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Keep browser credentials out of tenant workloads and pin gateway TLS."""
    # Arrange a running Solution with a deterministic gateway certificate.
    user = users[0]
    solution, compute = await create_running_solution(user)

    async with session_scope() as session:
        persisted_compute = await session.get(ComputeRegistry, compute.id)
        assert persisted_compute is not None
        persisted_compute.gateway_certificate = "test-gateway-ca"
        await session.commit()

    captured: dict[str, object] = {}

    # Observe real TLS construction while replacing only external network I/O.
    real_create_context = ssl.create_default_context
    real_client = httpx2.AsyncClient

    def record_context(
        _purpose: ssl.Purpose = ssl.Purpose.SERVER_AUTH,
        *,
        _cafile: str | None = None,
        _capath: str | None = None,
        cadata: str | None = None,
    ) -> ssl.SSLContext:
        """Record the CA bundle used for gateway verification.

        Returns:
            The real default TLS context used by the gateway client.

        """
        captured["cadata"] = cadata

        return real_create_context()

    def record_client(*, follow_redirects: bool, trust_env: bool, timeout: float, verify: ssl.SSLContext) -> httpx2.AsyncClient:
        """Record client trust configuration while delegating to the real client.

        Returns:
            The real HTTP client with the supplied trust and timeout settings.

        """
        assert follow_redirects is False
        assert trust_env is False
        assert timedelta(seconds=timeout) == timedelta(minutes=5)

        # Upstream HTTPS must receive an actual configured trust context.
        assert isinstance(verify, ssl.SSLContext)

        return real_client(follow_redirects=follow_redirects, trust_env=trust_env, timeout=timeout, verify=verify)

    async def send(_transport: object, request: httpx2.Request) -> httpx2.Response:
        """Record the exact headers crossing into the tenant workload.

        Returns:
            A text response carrying MCP headers for response-header filtering assertions.

        """
        captured["upstream_headers"] = {key.lower(): value for key, value in request.headers.items()}

        return make_upstream(
            200,
            {"content-type": "text/plain", "mcp-session-id": "private-session", "mcp-protocol-version": "2025-11-25"},
            b"proxied",
        )

    monkeypatch.setattr(ssl, "create_default_context", record_context)
    monkeypatch.setattr(httpx2, "AsyncClient", record_client)
    monkeypatch.setattr(httpx2.AsyncHTTPTransport, "handle_async_request", send)

    # Act
    response = await clients[0].post(
        f"/api/v1/solutions/{solution.id}/proxy/anything",
        content=b"payload",
        headers={
            "content-type": "text/plain",
            "authorization": "Bearer browser-session",
            "x-forwarded-for": "203.0.113.7",
            "x-forwarded-host": "attacker.example",
            "mcp-session-id": "caller-session",
            "mcp-protocol-version": "2025-11-25",
            "mcp-method": "tools/call",
            "mcp-name": "private_tool",
            "last-event-id": "caller-event",
        },
    )

    # Assert
    assert response.status_code == HTTPStatus.OK
    upstream_headers = captured.get("upstream_headers")
    assert isinstance(upstream_headers, dict)
    assert upstream_headers["content-type"] == "text/plain"
    assert "x-longlink-identity" in upstream_headers
    assert "authorization" not in upstream_headers
    assert "cookie" not in upstream_headers
    assert "x-forwarded-for" not in upstream_headers
    assert "x-forwarded-host" not in upstream_headers
    assert "mcp-session-id" not in upstream_headers

    # Ordinary runtime requests must not forward MCP session state.
    assert "mcp-protocol-version" not in upstream_headers
    assert "mcp-method" not in upstream_headers
    assert "mcp-name" not in upstream_headers
    assert "last-event-id" not in upstream_headers
    assert "mcp-session-id" not in response.headers
    assert "mcp-protocol-version" not in response.headers
    assert captured.get("cadata") == "test-gateway-ca"


# Both MCP endpoint spellings preserve the protocol's session metadata.
@pytest.mark.parametrize("path", ["mcp", "mcp/"])
async def test_solution_proxy_preserves_mcp_transport_metadata(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
    path: str,
) -> None:
    """Forward resumability and negotiation metadata without exposing browser credentials."""
    # Arrange
    solution, _ = await create_running_solution(users[0])
    captured: dict[str, str] = {}

    async def send(_transport: object, request: httpx2.Request) -> httpx2.Response:
        """Record transport metadata at the external gateway boundary.

        Returns:
            A JSON-RPC tool-list response with negotiated MCP headers and a private runtime cookie.

        """
        captured.update(request.headers)
        return make_upstream(
            200,
            {
                "content-type": "application/json",
                "mcp-session-id": "negotiated-session",
                "mcp-protocol-version": "2025-11-25",
                "set-cookie": "runtime=must-not-reach-browser",
            },
            b'{"jsonrpc":"2.0","id":1,"result":{"tools":[]}}',
        )

    monkeypatch.setattr(httpx2.AsyncHTTPTransport, "handle_async_request", send)

    # Act
    response = await clients[0].post(
        f"/api/v1/solutions/{solution.id}/proxy/{path}",
        headers={
            "accept": "application/json, text/event-stream",
            "mcp-session-id": "caller-session",
            "mcp-protocol-version": "2025-11-25",
            "mcp-method": "tools/list",
            "mcp-name": "list_tools",
            "last-event-id": "caller-event",
            "x-longlink-identity": "forged-identity",
        },
        json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"},
    )

    # Assert
    assert response.status_code == HTTPStatus.OK
    assert response.json() == {"jsonrpc": "2.0", "id": 1, "result": {"tools": []}}
    assert captured["accept"] == "application/json, text/event-stream"
    assert captured["mcp-session-id"] == "caller-session"
    assert captured["mcp-protocol-version"] == "2025-11-25"
    assert captured["mcp-method"] == "tools/list"
    assert captured["mcp-name"] == "list_tools"
    assert captured["last-event-id"] == "caller-event"
    profile, _access = identity.identity_token_data(captured["x-longlink-identity"], "test-identity-secret-01234567890")
    assert profile is not None
    assert profile.id == users[0].id

    # The runtime receives the authenticated Platform profile, not browser-supplied identity.
    assert profile.name == users[0].name
    assert profile.email == users[0].email
    assert profile.avatar == users[0].avatar
    assert "authorization" not in captured
    assert "cookie" not in captured
    assert response.headers["mcp-session-id"] == "negotiated-session"
    assert response.headers["mcp-protocol-version"] == "2025-11-25"
    assert "set-cookie" not in response.headers


async def test_solution_proxy_sanitizes_json_upstream_error(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Preserve public error details and retry metadata without exposing private diagnostics."""
    # Arrange
    solution, _ = await create_running_solution(users[0])
    close_count = 0

    def close() -> None:
        """Record upstream response cleanup on the error path."""
        nonlocal close_count
        close_count += 1

    gateway_response = make_upstream(
        429,
        {
            "content-type": "application/json",
            "retry-after": "17",
            "set-cookie": "upstream_session=private-json-cookie",
            "x-debug": "private-json-diagnostics",
        },
        # Only the explicit public detail may cross the proxy error boundary.
        b'{"detail":"Please retry shortly.","diagnostics":"private-json-diagnostics"}',
        on_close=close,
    )

    # Keep request construction real while controlling the gateway response.
    monkeypatch.setattr(httpx2.AsyncHTTPTransport, "handle_async_request", fake_gateway_request(gateway_response))

    # Act
    response = await clients[0].get(f"/api/v1/solutions/{solution.id}/proxy")

    # Assert
    assert response.status_code == HTTPStatus.TOO_MANY_REQUESTS
    assert response.json() == {"detail": "Please retry shortly."}
    assert response.headers["content-type"] == "application/json"
    assert response.headers["retry-after"] == "17"
    assert "set-cookie" not in response.headers
    assert "x-debug" not in response.headers
    assert close_count == 1


async def test_solution_proxy_sanitizes_html_upstream_error(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Replace private HTML errors with the public fallback while preserving upstream status."""
    # Arrange
    solution, _ = await create_running_solution(users[0])

    gateway_response = make_upstream(
        503,
        {
            "content-type": "text/html",
            "retry-after": "23",
            "set-cookie": "upstream_session=private-html-cookie",
            "x-debug": "private-html-diagnostics",
        },
        b"<html><body>private-html-diagnostics</body></html>",
    )
    monkeypatch.setattr(httpx2.AsyncHTTPTransport, "handle_async_request", fake_gateway_request(gateway_response))

    # Act
    response = await clients[0].get(f"/api/v1/solutions/{solution.id}/proxy")

    # Assert
    assert response.status_code == HTTPStatus.SERVICE_UNAVAILABLE
    assert response.json() == {"detail": "The Solution could not complete the request. Please try again later."}
    assert response.headers["content-type"] == "application/json"
    assert response.headers["retry-after"] == "23"
    assert "set-cookie" not in response.headers
    assert "x-debug" not in response.headers


async def test_solution_proxy_rejects_anonymous_without_gateway_access(client: AsyncClient, monkeypatch: pytest.MonkeyPatch) -> None:
    """Reject unauthenticated proxy requests before solution access checks."""
    # Arrange
    reject_gateway_access(monkeypatch)

    # Act
    response = await client.get(f"/api/v1/solutions/{UUID(int=1)}/proxy/views.json")

    # Assert
    assert response.status_code == HTTPStatus.UNAUTHORIZED
    assert response.json() == {"detail": "Not authenticated"}


@pytest.mark.parametrize(
    ("body", "stream_error"),
    [
        pytest.param(b'{"detail":"   "}', None, id="whitespace-detail"),
        pytest.param(b'{"detail":123}', None, id="non-string-detail"),
        pytest.param(b"[1,2]", None, id="non-object-payload"),
        pytest.param(b'{"detail":"' + b"x" * (64 * 1024) + b'"}', None, id="oversized"),
        # Incomplete upstream diagnostics must never become a public error detail.
        pytest.param([b'{"detail":"partial'], RecursionError("stream aborted"), id="aborted"),
    ],
)
async def test_solution_proxy_replaces_nonpublic_upstream_error_detail(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
    body: bytes | list[bytes],
    stream_error: Exception | None,
) -> None:
    """Replace non-public and unusable upstream errors with the safe fallback."""
    # Arrange
    solution, _ = await create_running_solution(users[0])

    gateway_response = make_upstream(502, {"content-type": "application/json"}, body, error=stream_error)
    monkeypatch.setattr(httpx2.AsyncHTTPTransport, "handle_async_request", fake_gateway_request(gateway_response))

    # Act
    response = await clients[0].get(f"/api/v1/solutions/{solution.id}/proxy")

    # Assert
    assert response.status_code == HTTPStatus.BAD_GATEWAY
    assert response.json() == {"detail": "The Solution could not complete the request. Please try again later."}
    assert response.headers["content-type"] == "application/json"


@pytest.mark.parametrize("origin", UNTRUSTED_ORIGINS)
async def test_solution_proxy_rejects_untrusted_origin_before_gateway_request(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    monkeypatch: pytest.MonkeyPatch,
    origin: str | None,
) -> None:
    """Reject missing, empty, and foreign origins before an authenticated write reaches the gateway."""
    # Fail if CSRF protection allows the request to reach the gateway.
    reject_gateway_access(monkeypatch)
    headers = untrusted_origin_headers(clients[0], origin)

    # Act
    response = await clients[0].post(f"/api/v1/solutions/{UUID(int=1)}/proxy/tasks", headers=headers)

    # Assert
    assert_origin_rejected(response)


async def test_solution_proxy_streams_response_without_upstream_content_type(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Keep proxy safety headers when the gateway omits a content type."""
    # Arrange
    solution, _ = await create_running_solution(users[0])
    close_count = 0

    def close() -> None:
        """Record gateway resource cleanup."""
        nonlocal close_count
        close_count += 1

    gateway_response = make_upstream(201, {}, b"proxied", on_close=close)
    monkeypatch.setattr(httpx2.AsyncHTTPTransport, "handle_async_request", fake_gateway_request(gateway_response))

    # Act
    response = await clients[0].get(f"/api/v1/solutions/{solution.id}/proxy")

    # Assert
    assert response.status_code == HTTPStatus.CREATED
    assert response.content == b"proxied"
    assert response.headers["cache-control"] == "no-store"
    assert response.headers["x-content-type-options"] == "nosniff"
    assert "content-type" not in response.headers
    assert close_count == 1


async def test_solution_proxy_times_out_before_gateway_response(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Reject a gateway request that does not produce response headers in time."""
    # Arrange a running Solution and a gateway that delays its initial response.
    solution, _infrastructure = await create_running_solution(users[0])

    async def send(_transport: object, _request: httpx2.Request) -> httpx2.Response:
        """Wait longer than the configured request deadline.

        Raises:
            AssertionError: If execution outlives the deadline instead of being cancelled.

        """
        await asyncio.sleep(0.01)
        msg = "timed-out gateway request must not complete"
        raise AssertionError(msg)

    monkeypatch.setattr(httpx2.AsyncHTTPTransport, "handle_async_request", send)
    monkeypatch.setattr(proxy_routes, "PROXY_REQUEST_TIMEOUT_SECONDS", 0.001)

    # Act
    response = await clients[0].get(f"/api/v1/solutions/{solution.id}/proxy")

    # Assert
    assert response.status_code == HTTPStatus.GATEWAY_TIMEOUT
    assert response.json() == {"detail": "Solution proxy request timed out"}


async def test_solution_proxy_propagates_timed_out_response_stream(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Report and close a solution response that streams too slowly."""
    # Arrange
    solution, _infrastructure = await create_running_solution(users[0])
    entered = asyncio.Event()
    release = asyncio.Event()
    cancellation: asyncio.CancelledError | None = None
    close_count = 0

    class BlockedStream(httpx2.AsyncByteStream):
        """Suspend upstream iteration until the production deadline cancels it."""

        async def __aiter__(self) -> AsyncGenerator[bytes, None]:
            """Signal entry and record the cancellation that interrupts the body.

            Yields:
                The delayed body chunk if cancellation does not interrupt it first.

            Raises:
                CancelledError: When the test cancels the body stream, after recording cancellation.

            """
            # Block without a sleep or a test-generated timeout error.
            nonlocal cancellation
            entered.set()
            try:
                await release.wait()
            except asyncio.CancelledError as exc:
                cancellation = exc
                raise

            # This chunk must not be delivered after streaming cancellation.
            yield b"late"

        @staticmethod
        async def aclose() -> None:
            """Record gateway resource cleanup."""
            # Observe the real response's close lifecycle.
            nonlocal close_count
            close_count += 1

    stream = BlockedStream()
    gateway_response = httpx2.Response(200, headers={"content-type": "text/plain"}, stream=stream)
    monkeypatch.setattr(httpx2.AsyncHTTPTransport, "handle_async_request", fake_gateway_request(gateway_response))
    monkeypatch.setattr(proxy_routes, "PROXY_RESPONSE_TIMEOUT_SECONDS", 0.001)

    # Act: keep the watchdog outside the expected production timeout assertion.
    async with asyncio.timeout(5):
        with pytest.raises(TimeoutError) as timeout:
            await clients[0].get(f"/api/v1/solutions/{solution.id}/proxy")

    # Assert
    assert entered.is_set()
    assert not release.is_set()
    assert isinstance(cancellation, asyncio.CancelledError)
    assert timeout.value.__cause__ is cancellation
    assert close_count == 1


@pytest.mark.parametrize(
    "content_type",
    ["image/svg+xml; charset=utf-8", "application/xhtml+xml; charset=utf-8", "application/json, text/html; charset=utf-8"],
)
async def test_solution_proxy_rejects_active_content(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
    content_type: str,
) -> None:
    """Reject active upstream documents and close their gateway resources."""
    # Arrange
    solution, _ = await create_running_solution(users[0])
    closed = False

    def close() -> None:
        """Record gateway cleanup."""
        nonlocal closed
        closed = True

    gateway_response = make_upstream(200, {"content-type": content_type}, b"active", on_close=close)
    monkeypatch.setattr(httpx2.AsyncHTTPTransport, "handle_async_request", fake_gateway_request(gateway_response))

    # Act
    response = await clients[0].get(f"/api/v1/solutions/{solution.id}/proxy")

    # Assert
    assert response.status_code == HTTPStatus.BAD_GATEWAY
    assert response.json() == {"detail": "Solution proxy returned an unsupported content type"}
    assert closed


async def test_solution_proxy_closes_gateway_response_when_upstream_stream_fails(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Release gateway resources when an upstream response fails mid-stream."""
    # Arrange
    solution, _ = await create_running_solution(users[0])
    close_count = 0

    def close() -> None:
        """Record the proxy resource release."""
        nonlocal close_count
        close_count += 1

    gateway_response = make_upstream(
        200,
        {"content-type": "text/plain"},
        b"partial",
        error=RuntimeError("upstream interrupted"),
        on_close=close,
    )
    monkeypatch.setattr(httpx2.AsyncHTTPTransport, "handle_async_request", fake_gateway_request(gateway_response))

    # Act and assert
    with pytest.raises(RuntimeError, match="upstream interrupted"):
        await clients[0].get(f"/api/v1/solutions/{solution.id}/proxy")
    assert close_count == 1


async def test_solution_proxy_forwards_streamed_request_body(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Forward a streamed request body without applying a Platform byte limit."""
    # Arrange
    solution, _infrastructure = await create_running_solution(users[0])
    captured: list[bytes] = []

    async def send(_transport: object, request: httpx2.Request) -> httpx2.Response:
        """Consume and record the body forwarded to the gateway.

        Returns:
            A successful uploaded acknowledgement after consuming the request body.

        """
        captured.append(await request.aread())
        return httpx2.Response(200, text="uploaded")

    monkeypatch.setattr(httpx2.AsyncHTTPTransport, "handle_async_request", send)

    async def content() -> AsyncIterator[bytes]:
        """Stream request chunks without a Platform byte limit.

        Yields:
            The 512-byte and 513-byte upload chunks.

        """
        yield b"x" * 512
        yield b"x" * 513

    # Act
    response = await clients[0].post(f"/api/v1/solutions/{solution.id}/proxy/upload", content=content())

    # Assert
    assert response.status_code == HTTPStatus.OK
    assert response.text == "uploaded"
    assert captured == [b"x" * 1025]


async def test_solution_proxy_allows_organization_read_members(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Sign exact endpoint grants for an Organization read member's current Solution role."""
    # Give a regular Organization member read access.
    owner = users[0]
    user = users[1]
    solution, _infrastructure = await create_running_solution(owner)
    definition = Catalog.model_validate(
        {
            "endpoints": [
                {"path": "/api/tasks", "method": "GET", "roles": ["read", "write"]},
                {"path": "/api/approve", "method": "POST", "roles": ["approver"]},
                {"path": "/api/tasks", "method": "POST", "roles": ["write"]},
            ],
        },
    )
    grants: list[list[int]] = []

    async def request(_transport: object, request: httpx2.Request) -> httpx2.Response:
        """Observe the real signed grants delivered to the gateway.

        Returns:
            A successful empty JSON response after recording the signed request.

        """
        _, access = identity.identity_token_data(request.headers["x-longlink-identity"], "test-identity-secret-01234567890")
        assert access is not None
        assert access.catalog == definition.digest
        grants.append(access.endpoints)
        return make_upstream(200, {"content-type": "application/json"}, b"{}")

    monkeypatch.setattr(httpx2.AsyncHTTPTransport, "handle_async_request", request)
    async with session_scope() as session:
        record = await session.get(PermissionCatalog, solution.deployed_revision_id)
        assert record is not None
        record.catalog = definition.model_dump(mode="json")
        pending = Revision(solution_id=solution.id, image="ghcr.io/longlink/dashboard:pending", envs={})
        session.add(pending)
        await session.flush()
        session.add(PermissionCatalog(revision_id=pending.id, catalog={"endpoints": [{"key": "GET /api/tasks"}]}))
        persisted = await session.get(Solution, solution.id)
        assert persisted is not None
        persisted.desired_revision_id = pending.id
        session.add(UserOrganization(user_id=user.id, organization_id=solution.organization_id, role=OrganizationRoles.read))
        session.add(SolutionMemberAccess(user_id=user.id, solution_id=solution.id, organization_id=solution.organization_id, role="read"))
        await session.commit()

    # Send the request as the non-owner identity under test.
    client = clients[1]

    # Role changes must produce current, ordered grants without changing Organization membership.
    for role, expected in (("read", [0]), ("write", [0, 2]), ("approver", [1]), ("removed-role", [])):
        async with session_scope() as session:
            assignment = await session.get(SolutionMemberAccess, (user.id, solution.id))
            assert assignment is not None
            assignment.role = role
            await session.commit()
        response = await client.get(f"/api/v1/solutions/{solution.id}/proxy/views.json")
        assert response.status_code == HTTPStatus.OK
        assert response.json() == {}
        assert grants[-1] == expected


@pytest_asyncio.fixture
async def legacy_catalog_solution(
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
    field: str,
    value: str,
    *,
    public: bool,
) -> Solution:
    """Persist a legacy runtime catalog and reject any attempted gateway connection.

    Returns:
        The Solution with a legacy permission catalog.

    """
    solution, _compute = await create_running_solution(users[0])
    async with session_scope() as session:
        record = await session.get(PermissionCatalog, solution.deployed_revision_id)
        assert record is not None
        record.catalog = {"endpoints": [{"path": "/api/tasks", "method": "GET", "roles": ["read"], field: value}]}
        persisted = await session.get(Solution, solution.id)
        assert persisted is not None
        persisted.public = public
        await session.commit()
    reject_gateway_access(monkeypatch)
    return solution


@pytest.mark.parametrize(("field", "value"), [("key", "GET /api/tasks"), ("summary", "tasks")])
@pytest.mark.parametrize("public", [False, True])
async def test_solution_proxy_rejects_legacy_catalog_before_gateway_access(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    legacy_catalog_solution: Solution,
    *,
    public: bool,
) -> None:
    """Fail closed rather than signing a normalized catalog for a legacy runtime guard."""
    # Arrange
    solution = legacy_catalog_solution
    prefix = "/api/v1/public/solutions" if public else "/api/v1/solutions"

    # Act
    response = await clients[0].get(f"{prefix}/{solution.id}/proxy/api/tasks")

    # Assert
    assert response.status_code == HTTPStatus.CONFLICT
    assert response.json() == {"detail": "Rebuild and deploy the Solution to load endpoint permissions"}


async def test_solution_proxy_rejects_cross_organization_access(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Reject a tenant's request to another Organization's Solution."""
    # Create a Solution owned by a separate Organization.
    owner = users[0]
    organization = await create_organization(owner)
    solution = await create_solution(organization)

    # Authorization rejection must happen before any gateway connection.
    reject_gateway_access(monkeypatch)

    # Request the other Organization's runtime through an authenticated session.
    response = await clients[1].get(f"/api/v1/solutions/{solution.id}/proxy/views.json")

    # Verify authorization rejects the request.
    assert response.status_code == HTTPStatus.FORBIDDEN
    assert response.json() == {"detail": "Access required"}


async def test_solution_proxy_rejects_membership_revoked_before_access_lookup(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Resolve revoked membership before forwarding any request to the gateway."""
    # Arrange
    solution, _ = await create_running_solution(users[0])
    member = users[1]
    async with session_scope() as session:
        session.add(UserOrganization(user_id=member.id, organization_id=solution.organization_id, role=OrganizationRoles.read))
        await session.commit()

    # Revoke the grant immediately before the real access lookup reads it.
    real_access = proxy_routes.organizations.solution_runtime_access

    async def access(
        session: AsyncSession,
        user_id: UUID,
        solution_id: UUID,
    ) -> tuple[Solution, ComputeRegistry, dict[str, object] | None, str | None]:
        """Delete the member grant before resolving current access.

        Returns:
            The real runtime-access result if access remains after revocation.

        """
        async with session_scope() as revocation_session:
            membership = await revocation_session.get(UserOrganization, (member.id, solution.organization_id))
            assert membership is not None
            await revocation_session.delete(membership)
            await revocation_session.commit()
        return await real_access(session, user_id, solution_id)

    # Reject admission before the proxy attempts any gateway I/O.
    monkeypatch.setattr(proxy_routes.organizations, "solution_runtime_access", access)
    reject_gateway_access(monkeypatch)

    # Act
    response = await clients[1].get(f"/api/v1/solutions/{solution.id}/proxy/views.json")

    # Assert
    assert response.status_code == HTTPStatus.FORBIDDEN
    assert response.json() == {"detail": "Access required"}


async def test_solution_proxy_returns_unavailable_when_gateway_request_fails(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Return unavailable when the authenticated cluster gateway request fails."""
    # Prepare a running Solution and a gateway client that fails transport.
    user = users[0]
    solution, _ = await create_running_solution(user)

    async def send(_transport: object, _request: httpx2.Request) -> httpx2.Response:
        """Raise a proxy transport error.

        Raises:
            HTTPError: Always, to model an upstream transport failure.

        """
        msg = "gateway unavailable"
        raise httpx2.HTTPError(msg)

    monkeypatch.setattr(httpx2.AsyncHTTPTransport, "handle_async_request", send)
    client = clients[0]

    # Proxy a request through the failing gateway client.
    response = await client.get(f"/api/v1/solutions/{solution.id}/proxy/i18n/en.json")

    # Verify transport failure is translated without losing the target URL.
    assert response.status_code == HTTPStatus.SERVICE_UNAVAILABLE
    assert response.json() == {"detail": "Solution proxy request failed"}


@pytest.mark.parametrize("method", ["PATCH", "POST", "PUT"])
async def test_solution_proxy_rejects_disabled_access(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    method: str,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Reject mutating proxy requests when Solution access is disabled."""
    # Restrict the caller to Organization read access.
    user = users[0]
    solution, _ = await create_running_solution(user)

    async with session_scope() as session:
        organization_membership = await session.get(UserOrganization, (user.id, solution.organization_id))
        assert organization_membership is not None
        organization_membership.role = OrganizationRoles.read
        assignment = await session.get(SolutionMemberAccess, (user.id, solution.id))
        assert assignment is not None
        assignment.role = None
        await session.commit()

    client = clients[0]
    reject_gateway_access(monkeypatch)

    # Attempt a mutating Solution proxy request.
    response = await client.request(method, f"/api/v1/solutions/{solution.id}/proxy/api/tasks")

    # Disabled Solution access is rejected before any gateway request.
    assert response.status_code == HTTPStatus.FORBIDDEN
    assert response.json() == {"detail": "Solution access required"}


async def test_solution_proxy_allows_write_member_to_post(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Forward a write-method proxy request from an Organization write member."""
    # Arrange
    user = users[0]
    solution, _ = await create_running_solution(user)
    async with session_scope() as session:
        organization_membership = await session.get(UserOrganization, (user.id, solution.organization_id))
        assert organization_membership is not None
        organization_membership.role = OrganizationRoles.write
        await session.commit()

    gateway_response = make_upstream(200, {"content-type": "application/json"}, b"{}")
    monkeypatch.setattr(httpx2.AsyncHTTPTransport, "handle_async_request", fake_gateway_request(gateway_response))

    # Act
    response = await clients[0].post(f"/api/v1/solutions/{solution.id}/proxy/api/tasks")

    # Assert
    assert response.status_code == HTTPStatus.OK
    assert response.json() == {}


async def test_solution_proxy_delete_rejects_disabled_solution_member(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Organization write access cannot bypass disabled Solution access."""
    # Arrange
    user = users[0]
    solution, _ = await create_running_solution(user)
    async with session_scope() as session:
        organization_membership = await session.get(UserOrganization, (user.id, solution.organization_id))
        assert organization_membership is not None
        organization_membership.role = OrganizationRoles.write
        assignment = await session.get(SolutionMemberAccess, (user.id, solution.id))
        assert assignment is not None
        assignment.role = None
        await session.commit()

    reject_gateway_access(monkeypatch)

    # Act
    response = await clients[0].request("DELETE", f"/api/v1/solutions/{solution.id}/proxy/api/tasks")

    # Assert
    assert response.status_code == HTTPStatus.FORBIDDEN
    assert response.json() == {"detail": "Solution access required"}


async def test_solution_proxy_delete_allows_maintain_member(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Forward proxy DELETE from an Organization maintain member to the gateway."""
    # Arrange
    user = users[0]
    solution, _ = await create_running_solution(user)
    async with session_scope() as session:
        organization_membership = await session.get(UserOrganization, (user.id, solution.organization_id))
        assert organization_membership is not None
        organization_membership.role = OrganizationRoles.maintain
        await session.commit()
    monkeypatch.setattr(
        # Use a harmless upstream response while observing request admission.
        httpx2.AsyncHTTPTransport,
        "handle_async_request",
        fake_gateway_request(make_upstream(200, {"content-type": "application/json"}, b"{}")),
    )

    # Act
    response = await clients[0].request("DELETE", f"/api/v1/solutions/{solution.id}/proxy/api/tasks")

    # Assert
    assert response.status_code == HTTPStatus.OK
    assert response.json() == {}


async def test_solution_proxy_shows_loading_when_solution_is_not_ready(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Return a loading response while solution reconciliation is pending."""
    # Prepare a Solution whose reconciliation is still pending.
    owner = users[0]
    organization = await create_organization(owner)
    solution = await create_solution(organization)
    client = clients[0]
    reject_gateway_access(monkeypatch)

    # Request runtime content before the Solution is ready.
    response = await client.get(f"/api/v1/solutions/{solution.id}/proxy/views.json")

    # Verify readiness has a readable error detail and cannot be cached.
    assert response.status_code == HTTPStatus.SERVICE_UNAVAILABLE
    assert response.json() == {"detail": "Solution is not ready yet. Please try again shortly."}
    assert response.headers["cache-control"] == "no-store"


@pytest.mark.parametrize("running", [False, True])
@pytest.mark.parametrize("missing", ["assignment", "catalog", "revision", "legacy", "malformed"])
async def test_solution_proxy_checks_readiness_before_deployed_permissions(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
    *,
    running: bool,
    missing: str,
) -> None:
    """Preserve readiness precedence while requiring exact deployed permissions for admission."""
    # Arrange
    solution, _ = await create_running_solution(users[0])
    async with session_scope() as session:
        persisted = await session.get(Solution, solution.id)
        assert persisted is not None
        persisted.status = Status.running if running else Status.creating
        if missing == "assignment":
            assignment = await session.get(SolutionMemberAccess, (users[0].id, solution.id))
            assert assignment is not None
            await session.delete(assignment)
            session.add(UserOrganization(user_id=users[1].id, organization_id=solution.organization_id, role=OrganizationRoles.read))
            session.add(
                SolutionMemberAccess(user_id=users[1].id, solution_id=solution.id, organization_id=solution.organization_id, role="write"),
            )
        elif missing == "revision":
            persisted.deployed_revision_id = None
        else:
            record = await session.get(PermissionCatalog, solution.deployed_revision_id)
            assert record is not None
            if missing == "catalog":
                await session.delete(record)
            else:
                record.catalog = {"endpoints": [{"key": "GET /api/tasks"}]} if missing == "legacy" else {"endpoints": "invalid"}
        await session.commit()
    reject_gateway_access(monkeypatch)

    # Act
    if running and missing == "malformed":
        with pytest.raises(ValidationError):
            await clients[0].get(f"/api/v1/solutions/{solution.id}/proxy/views.json")
        return
    response = await clients[0].get(f"/api/v1/solutions/{solution.id}/proxy/views.json")

    # Assert
    if not running:
        assert response.status_code == HTTPStatus.SERVICE_UNAVAILABLE
        assert response.json() == {"detail": "Solution is not ready yet. Please try again shortly."}
        assert response.headers["cache-control"] == "no-store"
    elif missing == "legacy":
        assert response.status_code == HTTPStatus.CONFLICT
        assert response.json() == {"detail": "Rebuild and deploy the Solution to load endpoint permissions"}
    else:
        assert response.status_code == HTTPStatus.FORBIDDEN
        assert response.json() == {"detail": "Solution access required"}


async def test_solution_proxy_returns_unavailable_when_gateway_requirement_is_missing(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Return unavailable when the Solution's signed identity key is absent."""
    # Arrange a running Solution with one persisted readiness requirement omitted.
    solution, _ = await create_running_solution(users[0])
    async with session_scope() as session:
        persisted_solution = await session.get(Solution, solution.id)
        assert persisted_solution is not None
        persisted_solution.secrets = {}
        await session.commit()

    reject_gateway_access(monkeypatch)

    # Act
    response = await clients[0].get(f"/api/v1/solutions/{solution.id}/proxy/views.json")

    # Assert
    assert response.status_code == HTTPStatus.SERVICE_UNAVAILABLE
    assert response.json() == {"detail": "Solution gateway is not ready"}


async def test_solution_proxy_forwards_error_negotiation_headers(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Forward actionable error metadata without upstream cookies or body headers."""
    # Arrange
    solution, _ = await create_running_solution(users[0])

    gateway_response = make_upstream(
        401,
        {
            "content-type": "application/json",
            "www-authenticate": 'Bearer realm="solution"',
            "allow": "GET, POST",
            "set-cookie": "upstream_session=private-error-cookie",
            "content-length": "42",
        },
        b'{"detail":"Authentication required."}',
    )
    monkeypatch.setattr(httpx2.AsyncHTTPTransport, "handle_async_request", fake_gateway_request(gateway_response))

    # Act
    response = await clients[0].get(f"/api/v1/solutions/{solution.id}/proxy")

    # Assert
    assert response.status_code == HTTPStatus.UNAUTHORIZED
    assert response.json() == {"detail": "Authentication required."}
    assert response.headers["www-authenticate"] == 'Bearer realm="solution"'
    assert response.headers["allow"] == "GET, POST"
    assert "set-cookie" not in response.headers
    assert response.headers.get("content-length") in {None, str(len(response.content))}


@pytest.fixture
async def request_scope(users: tuple[User, User, User]) -> AsyncGenerator[SimpleNamespace]:
    """Supply real authorized runtime state while exercising proxy resource ownership.

    Yields:
        The running Solution, user, close observations, and proxy invocation arguments.

    """
    # Keep HTTP cleanup observable through the production runtime scope.
    closed: list[str] = []
    solution, _ = await create_running_solution(users[0])
    user = users[0]
    request = Request(
        {
            "type": "http",
            "method": "POST",
            "scheme": "https",
            "server": ("platform.example", 443),
            "path": "/proxy/health/status",
            "raw_path": b"/proxy/health%2Fstatus",
            "query_string": b"verbose=true&raw=%2F+%25",
            "headers": [(b"content-type", b"application/json"), (b"authorization", b"untrusted"), (b"host", b"untrusted")],
        },
    )
    async with session_scope() as session:
        yield SimpleNamespace(
            solution=solution,
            user=user,
            closed=closed,
            # Keep the request-scope inputs explicit for cleanup tests.
            request=request,
            kwargs={"solution_id": solution.id, "user": user, "session": session},
        )


class GatewayClient(httpx2.AsyncClient):
    """Keep real HTTP request construction while recording client cleanup."""

    # Observe independently acquired response and client cleanup.
    closed: list[str]

    async def aclose(self) -> None:
        """Record client cleanup."""
        self.closed.append("client")
        await super().aclose()


async def test_gateway_response_closes_client_when_response_close_fails(
    monkeypatch: pytest.MonkeyPatch,
    request_scope: SimpleNamespace,
) -> None:
    """Close the client even when the streamed response fails to close."""

    # Provide independently observable response and client cleanup paths.
    class Response(httpx2.Response):
        """Expose a real HTTP response with failing cleanup."""

        def __init__(self) -> None:
            """Supply the successful gateway response contract."""
            super().__init__(200, headers={"content-type": "text/plain"})

        @staticmethod
        async def aclose() -> None:
            """Fail response cleanup.

            Raises:
                RuntimeError: Always, to model an upstream response-close failure.

            """
            request_scope.closed.append("response")
            msg = "response close failed"
            raise RuntimeError(msg)

    class Client(GatewayClient):
        """Return the upstream response.

        Returns:
            The controlled upstream response whose cleanup fails.

        """

        closed = request_scope.closed

        @staticmethod
        async def send(_request: httpx2.Request, **_kwargs: object) -> httpx2.Response:
            """Return the upstream response.

            Returns:
                The controlled upstream response whose cleanup fails.

            """
            return Response()

    monkeypatch.setattr(proxy_routes.httpx2, "AsyncClient", Client)

    # Verify the response stays open until the request scope exits.
    async with AsyncExitStack() as scope:
        runtime = await scope.enter_async_context(asynccontextmanager(proxy_routes.runtime_scope)())
        proxy = proxy_routes.ProxyRequest(request_scope.request, runtime, "health/status")
        await proxy_routes.proxy_solution_request(**request_scope.kwargs, proxy=proxy)
        assert request_scope.closed == []
        with pytest.raises(RuntimeError, match="response close failed"):
            await scope.aclose()
    assert request_scope.closed == ["response", "client"]


async def test_gateway_request_closes_client_when_send_is_cancelled(
    monkeypatch: pytest.MonkeyPatch,
    request_scope: SimpleNamespace,
) -> None:
    """Close partial acquisitions immediately when cancellation interrupts response creation."""
    # Arrange a send that remains pending until its caller is cancelled.
    entered = asyncio.Event()

    class Client(GatewayClient):
        """Suspend request submission before a response is acquired."""

        closed = request_scope.closed

        @staticmethod
        async def send(_request: httpx2.Request, **_kwargs: object) -> httpx2.Response:
            """Signal entry and wait for task cancellation.

            Returns:
                The unresolved future's response only if the test supplies one before cancellation.

            """
            entered.set()
            return await asyncio.Future[httpx2.Response]()

    monkeypatch.setattr(proxy_routes.httpx2, "AsyncClient", Client)

    # Failed acquisition cleans up before the caller releases runtime resources.
    async with asynccontextmanager(proxy_routes.runtime_scope)() as runtime:
        proxy = proxy_routes.ProxyRequest(request_scope.request, runtime, "health/status")
        task = asyncio.create_task(proxy_routes.proxy_solution_request(**request_scope.kwargs, proxy=proxy))
        try:
            await asyncio.wait_for(entered.wait(), timeout=1)
            task.cancel()

            # Cancellation must promptly unwind the partially acquired runtime scope.
            async with asyncio.timeout(1):
                with pytest.raises(asyncio.CancelledError):
                    await task

            # Interrupted submission releases its acquired client immediately.
            assert request_scope.closed == ["client"]
        finally:
            # Always reap the request task, including failures before send is entered.
            task.cancel()
            async with asyncio.timeout(1):
                await asyncio.gather(task, return_exceptions=True)
    assert request_scope.closed == ["client"]


async def test_gateway_request_forwards_identity_and_defers_cleanup(
    monkeypatch: pytest.MonkeyPatch,
    request_scope: SimpleNamespace,
) -> None:
    """Retain exact signed request construction and defer upstream cleanup until runtime exit."""
    # Use the real HTTP request builder while recording transport and cleanup.
    captured_request: httpx2.Request | None = None

    class Response(httpx2.Response):
        """Record cleanup of the intercepted gateway response."""

        def __init__(self) -> None:
            """Supply the successful gateway response contract."""
            super().__init__(200, headers={"content-type": "text/plain"})

        async def aclose(self) -> None:
            """Record response cleanup."""
            request_scope.closed.append("response")
            await super().aclose()

    class Client(GatewayClient):
        """Intercept gateway transport and record client cleanup."""

        closed = request_scope.closed

        @staticmethod
        async def send(request: httpx2.Request, *, stream: bool = False, **_kwargs: object) -> httpx2.Response:
            """Capture the actual outbound request without closing its response.

            Returns:
                The controlled upstream response retained for lifecycle assertions.

            """
            nonlocal captured_request
            captured_request = request
            assert stream is True
            return Response()

    monkeypatch.setattr(proxy_routes.httpx2, "AsyncClient", Client)

    # Assert the quoted decoded path, raw query, signed identity, and safe header forwarding.
    async with AsyncExitStack() as runtime:
        proxy = proxy_routes.ProxyRequest(request_scope.request, runtime, "health/status")
        await proxy_routes.proxy_solution_request(**request_scope.kwargs, proxy=proxy)
        assert captured_request is not None
        request = captured_request
        identity_token = request.headers["x-longlink-identity"]
        profile, _access = proxy_routes.identity.identity_token_data(identity_token, "test-identity-secret-01234567890")
        assert profile.id == request_scope.user.id
        assert request.method == "POST"
        assert request.url == "https://gateway.example/health/status?verbose=true&raw=%2F+%25"
        assert request.url.raw_path == b"/health/status?verbose=true&raw=%2F+%25"

        # Route the normalized path with the internal Solution hostname.
        assert request.headers["host"] == (
            f"solution-{request_scope.solution.id}.longlink-compute-{request_scope.solution.organization_id.hex}.svc.cluster.local"
        )
        assert request.headers["content-type"] == "application/json"
        assert "authorization" not in request.headers
        assert request_scope.closed == []
    assert request_scope.closed == ["response", "client"]
