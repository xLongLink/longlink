import httpx2
import pytest
import asyncio
import gateway
import hashlib
import secrets
import pytest_asyncio
from src import gateway as connector
from http import HTTPStatus
from uuid import UUID
from fastapi import FastAPI
from src.mcp import MCPMiddleware
from datetime import UTC, datetime, timedelta
from sqlmodel import col
from factories import create_solution, create_organization
from mcp.types import Tool
from src.utils import passwords
from contextlib import asynccontextmanager
from sqlalchemy import delete, select
from src.frontend import DevelopmentCORS
from urllib.parse import parse_qs, urlsplit
from unittest.mock import AsyncMock
from src.kubernetes import namespace
from src.routes.mcp import router
from collections.abc import AsyncGenerator
from src.environments import env
from src.models.statuses import Status
from src.database.session import session_scope
from src.database.services import mcp
from src.models.permissions import Catalog, Endpoint
from starlette.applications import Starlette
from src.database.models.mcp import MCPCode, MCPToken
from src.models.organizations import DatabaseState
from src.database.models.users import User
from src.database.models.solutions import Solution
from src.database.models.association import UserOrganization
from src.database.models.permissions import SolutionMemberAccess
from src.database.models.organizations import Organization

IDENTITY_CATALOG = Catalog(endpoints=[Endpoint(path="/api/identity", method="GET", roles=["read", "write"])])
MCP_HEADERS = {"accept": "application/json, text/event-stream"}
LIST_TOOLS = {"jsonrpc": "2.0", "id": 1, "method": "tools/list"}

pytestmark = pytest.mark.usefixtures("reset_db", "connector_lifespan")


async def test_solution_tools_rejects_duplicate_upstream_names(monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture) -> None:
    """Reject the entire catalog when an upstream repeats an authorized tool name."""
    # Arrange
    solution_id = UUID(int=1)
    tool = Tool(name="shared", input_schema={"type": "object"}, _meta={"longlink": {"method": "GET", "path": "/api/identity"}})
    client = connector.Client("https://solution.invalid/mcp")
    monkeypatch.setattr(client, "list_tools", AsyncMock(return_value=[tool, tool]))

    @asynccontextmanager
    async def connect(_solution_id: UUID) -> AsyncGenerator[tuple[connector.Client, set[str]]]:
        """Supply a connected upstream at the discovery boundary.

        Yields:
            The upstream client and its authorized endpoint.

        """
        yield client, {"GET /api/identity"}

    monkeypatch.setattr(connector, "upstream", connect)

    # Act
    tools = await connector.solution_tools(solution_id, "Example")

    # Assert
    assert tools == []
    assert f"MCP catalog unavailable for Solution {solution_id}" in caplog.text


@pytest_asyncio.fixture
async def connector_lifespan() -> AsyncGenerator[None]:
    """Run only the MCP transport lifespan without starting platform background jobs."""
    ready = asyncio.Event()
    stop = asyncio.Event()

    async def serve() -> None:
        """Enter and exit the transport cancel scope in the same task."""
        async with connector.app.lifespan(connector.app):
            ready.set()
            await stop.wait()

    task = asyncio.create_task(serve())
    try:
        await asyncio.wait_for(ready.wait(), timeout=5)
        yield
    finally:
        stop.set()
        await task


@pytest_asyncio.fixture
async def authorization_request(
    clients: tuple[httpx2.AsyncClient, httpx2.AsyncClient, httpx2.AsyncClient],
    users: tuple[User, User, User],
) -> tuple[Solution, dict[str, str]]:
    """Register a real client and prepare a Solution authorization request without granting access.

    Returns:
        The selectable Solution and the registered client's authorization parameters.

    """
    # Create current Organization access and a public client without granting anything at registration.
    organization = await create_organization(users[0])
    solution = await create_solution(organization, catalog=IDENTITY_CATALOG)
    registration = await clients[0].post(
        "/api/v1/mcp/register",
        json={"client_name": "Test client", "redirect_uris": ["https://client.example/callback?keep=1"]},
    )
    assert registration.status_code == HTTPStatus.CREATED, registration.text
    request = {
        "client_id": registration.json()["client_id"],
        "redirect_uri": "https://client.example/callback?keep=1",
        # Authorization targets the platform; browser consent selects Solutions.
        "resource": mcp.resource(),
        "response_type": "code",
        "code_challenge_method": "S256",
        "code_challenge": "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
        "state": "client-state",
    }
    return solution, request


@pytest_asyncio.fixture
async def authorization(
    clients: tuple[httpx2.AsyncClient, httpx2.AsyncClient, httpx2.AsyncClient],
    authorization_request: tuple[Solution, dict[str, str]],
) -> tuple[Solution, dict[str, str], dict[str, str]]:
    """Approve the registered request through browser authentication and prepare its code exchange.

    Returns:
        The Solution, authorization request, and single-use code-exchange parameters.

    """
    # Approve explicitly with a real browser cookie and capture only the client's authorization code.
    solution, request = authorization_request
    verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"
    response = await clients[0].post(
        "/api/v1/mcp/consent",
        json={**request, "approve": True, "organization_id": str(solution.organization_id), "solution_ids": [str(solution.id)]},
    )
    assert response.status_code == HTTPStatus.OK, response.text
    query = parse_qs(urlsplit(response.json()["url"]).query)
    assert query["state"] == [request["state"]]
    assert query["keep"] == ["1"]
    exchange = {
        "grant_type": "authorization_code",
        "code": query["code"][0],
        # Exchange proof must match the approved public client and callback.
        "client_id": request["client_id"],
        "redirect_uri": request["redirect_uri"],
        "resource": request["resource"],
        "code_verifier": verifier,
    }
    return solution, request, exchange


async def test_mcp_discovery_challenge_is_public_and_resource_specific(client: httpx2.AsyncClient) -> None:
    """Discover authorization without exposing Solution existence or accepting anonymous runtime calls."""
    # Act
    response = await client.post("/api/v1/mcp")
    metadata_path = "/.well-known/oauth-protected-resource/api/v1/mcp"
    metadata = await client.get(metadata_path)
    server = await client.get("/.well-known/oauth-authorization-server")

    # Assert
    assert response.status_code == HTTPStatus.UNAUTHORIZED
    assert f'resource_metadata="{env.PUBLIC_URL}{metadata_path}"' in response.headers["www-authenticate"]
    assert metadata.json()["resource"] == mcp.resource()
    assert metadata.json()["authorization_servers"] == [env.PUBLIC_URL]
    assert server.json()["code_challenge_methods_supported"] == ["S256"]
    assert server.json()["grant_types_supported"] == ["authorization_code"]


async def test_development_cors_keeps_mcp_clients_separate(monkeypatch: pytest.MonkeyPatch) -> None:
    """Allow Bun to send cookies without blocking public MCP preflights."""
    # Arrange
    monkeypatch.setattr(env, "DEV_SERVER", True)
    app = FastAPI()
    app.include_router(router)
    app.add_middleware(MCPMiddleware)
    app.add_middleware(DevelopmentCORS)
    headers = {"origin": env.PUBLIC_URL, "access-control-request-method": "POST", "access-control-request-headers": "content-type"}
    external = {**headers, "origin": "https://client.example", "access-control-request-headers": "authorization,mcp-protocol-version"}

    # Act
    async with httpx2.AsyncClient(transport=httpx2.ASGITransport(app=app), base_url=env.api_url) as client:
        login = await client.options("/api/v1/auth/password/login", headers=headers)
        denied = await client.options("/api/v1/auth/password/login", headers={**headers, "origin": "http://localhost:5174"})
        resource = await client.options("/api/v1/mcp", headers=external)
        metadata = await client.get("/.well-known/oauth-protected-resource", headers={"origin": env.PUBLIC_URL})

    # Assert
    assert login.status_code == HTTPStatus.OK
    assert login.headers["access-control-allow-origin"] == env.PUBLIC_URL
    assert login.headers["access-control-allow-credentials"] == "true"
    assert "access-control-allow-origin" not in denied.headers
    assert resource.status_code == HTTPStatus.OK
    assert "access-control-allow-credentials" not in resource.headers
    assert metadata.json()["resource"] == "http://localhost:8000/api/v1/mcp"
    assert metadata.headers["access-control-allow-origin"] == env.PUBLIC_URL
    assert metadata.headers["access-control-allow-credentials"] == "true"


async def test_mcp_cors_allows_bearer_clients_but_not_cookie_consent(client: httpx2.AsyncClient) -> None:
    """Permit browser MCP transports without granting cross-origin login or consent access."""
    # Act
    headers = {
        "origin": "https://client.example",
        "access-control-request-method": "POST",
        "access-control-request-headers": "authorization,mcp-protocol-version,content-type",
    }
    resource = await client.options("/api/v1/mcp", headers=headers)
    exchange = await client.options("/api/v1/mcp/token", headers=headers)
    consent = await client.options("/api/v1/mcp/consent", headers=headers)
    login = await client.options("/api/v1/auth/password/login", headers=headers)

    # Assert
    assert resource.status_code == HTTPStatus.OK
    assert exchange.status_code == HTTPStatus.OK
    assert "access-control-allow-credentials" not in exchange.headers
    assert "access-control-allow-origin" not in consent.headers
    assert "access-control-allow-origin" not in login.headers


async def test_mcp_authorization_navigates_to_first_party_approval_and_loads_consent(
    client: httpx2.AsyncClient,
    clients: tuple[httpx2.AsyncClient, httpx2.AsyncClient, httpx2.AsyncClient],
    authorization_request: tuple[Solution, dict[str, str]],
) -> None:
    """Open approval on LongLink and expose consent metadata only to authorized browser users."""
    # Act
    solution, request = authorization_request
    navigation = await client.get("/api/v1/mcp/authorize", params=request, follow_redirects=False)
    consent = await clients[0].get("/api/v1/mcp/consent", params=request)
    anonymous = await client.get("/api/v1/mcp/consent", params=request)
    invalid = await client.get("/api/v1/mcp/authorize", params={**request, "redirect_uri": "https://evil.example"}, follow_redirects=False)

    # Assert
    assert navigation.status_code == HTTPStatus.FOUND
    location = urlsplit(navigation.headers["location"])
    assert navigation.headers["location"].startswith(f"{env.PUBLIC_URL}/mcp/authorize?")
    assert parse_qs(location.query)["resource"] == [request["resource"]]
    assert navigation.headers["x-frame-options"] == "DENY"
    assert consent.status_code == HTTPStatus.OK
    assert consent.json()["client_name"] == "Test client"
    assert consent.json()["redirect_uri"] == request["redirect_uri"]
    assert [choice["id"] for choice in consent.json()["solutions"]] == [str(solution.id)]
    assert anonymous.status_code == HTTPStatus.UNAUTHORIZED
    assert invalid.status_code == HTTPStatus.BAD_REQUEST
    assert "location" not in invalid.headers


# Discovery cannot authorize arbitrary origins or non-MCP runtime paths.
@pytest.mark.parametrize(
    "resource",
    ["https://attacker.example/mcp", "not-a-resource", f"{env.PUBLIC_URL}/api/v1/solutions/{UUID(int=2)}/proxy/api/data"],
)
async def test_mcp_exchange_rejects_non_mcp_resource_audiences(
    client: httpx2.AsyncClient,
    authorization: tuple[Solution, dict[str, str], dict[str, str]],
    resource: str,
) -> None:
    """Reject foreign or non-MCP audiences before consuming the approved code."""
    # Act
    _, _, exchange = authorization
    response = await client.post("/api/v1/mcp/token", data={**exchange, "resource": resource})
    valid = await client.post("/api/v1/mcp/token", data=exchange)

    # Assert
    assert response.status_code == HTTPStatus.BAD_REQUEST
    assert response.json()["error"] == "invalid_target"
    assert valid.status_code == HTTPStatus.OK


async def test_mcp_expired_code_cannot_be_exchanged(
    client: httpx2.AsyncClient,
    authorization: tuple[Solution, dict[str, str], dict[str, str]],
) -> None:
    """Reject expired authorization proof even with the correct verifier and callback."""
    # Arrange
    _, _, exchange = authorization
    async with session_scope() as session:
        code = await session.get(MCPCode, mcp.digest(exchange["code"]))
        assert code is not None
        code.expires_at = datetime.now(UTC) - timedelta(seconds=1)
        await session.commit()

    # Act and Assert
    response = await client.post("/api/v1/mcp/token", data=exchange)
    assert response.status_code == HTTPStatus.BAD_REQUEST
    assert response.json()["error"] == "invalid_grant"


@pytest.mark.parametrize("invalidation", ["membership", "password", "deleted-account", "deleted-organization", "deleted-solution"])
async def test_mcp_code_exchange_rechecks_identity_and_membership(
    client: httpx2.AsyncClient,
    users: tuple[User, User, User],
    authorization: tuple[Solution, dict[str, str], dict[str, str]],
    invalidation: str,
) -> None:
    """Reject previous consent after access is revoked without issuing a token."""
    # Arrange
    solution, _, exchange = authorization
    async with session_scope() as session:
        if invalidation == "membership":
            await session.execute(delete(UserOrganization).where(col(UserOrganization.user_id) == users[0].id))
        elif invalidation == "deleted-organization":
            organization = await session.get(Organization, solution.organization_id)
            assert organization is not None
            organization.deleted_at = datetime.now(UTC)
        elif invalidation == "deleted-solution":
            current = await session.get(Solution, solution.id)
            assert current is not None
            current.deleted_at = datetime.now(UTC)
        else:
            user = await session.get(User, users[0].id)
            assert user is not None

            # Change account state after authorization proof has already been issued.
            if invalidation == "password":
                user.password = await passwords.hash_password(secrets.token_urlsafe(32))
            else:
                user.deleted_at = datetime.now(UTC)
        await session.commit()

    # Act
    response = await client.post("/api/v1/mcp/token", data=exchange)

    # Assert
    assert response.status_code == HTTPStatus.BAD_REQUEST
    assert response.json()["error"] == "invalid_grant"
    async with session_scope() as session:
        tokens = await session.scalars(select(MCPToken).where(col(MCPToken.user_id) == users[0].id))
        assert tokens.all() == []


async def test_mcp_consent_rejects_membership_in_another_organization(
    clients: tuple[httpx2.AsyncClient, httpx2.AsyncClient, httpx2.AsyncClient],
    users: tuple[User, User, User],
    authorization_request: tuple[Solution, dict[str, str]],
) -> None:
    """Keep another Organization's member from reading consent or approving access."""
    # Arrange
    solution, request = authorization_request
    await create_organization(users[1])

    # Act
    consent = await clients[1].get("/api/v1/mcp/consent", params=request)
    approval = await clients[1].post(
        "/api/v1/mcp/consent",
        json={**request, "approve": True, "organization_id": str(solution.organization_id), "solution_ids": [str(solution.id)]},
    )

    # Assert
    assert consent.status_code == HTTPStatus.OK
    assert consent.json()["solutions"] == []
    assert approval.status_code == HTTPStatus.FORBIDDEN
    other_organization = await create_organization(users[0], name="Other")
    other_solution = await create_solution(other_organization, catalog=IDENTITY_CATALOG)
    mixed = await clients[0].post(
        "/api/v1/mcp/consent",
        json={
            **request,
            "approve": True,
            "organization_id": str(solution.organization_id),
            "solution_ids": [str(solution.id), str(other_solution.id)],
        },
    )
    assert mixed.status_code == HTTPStatus.FORBIDDEN
    async with session_scope() as session:
        code = await session.scalar(select(MCPCode))
        assert code is None


async def test_mcp_concurrent_code_exchange_issues_only_one_token(
    client: httpx2.AsyncClient,
    authorization: tuple[Solution, dict[str, str], dict[str, str]],
) -> None:
    """Keep single-use authorization proof single-use when requests overlap."""
    # Race two independent client requests against the same approved code.
    _, _, exchange = authorization
    responses = await asyncio.gather(client.post("/api/v1/mcp/token", data=exchange), client.post("/api/v1/mcp/token", data=exchange))
    assert sorted(response.status_code for response in responses) == [HTTPStatus.OK, HTTPStatus.BAD_REQUEST]
    async with session_scope() as session:
        tokens = await session.scalars(select(MCPToken))
        assert len(tokens.all()) == 1


async def test_mcp_exchange_is_single_use_and_stores_only_hashes(
    client: httpx2.AsyncClient,
    clients: tuple[httpx2.AsyncClient, httpx2.AsyncClient, httpx2.AsyncClient],
    authorization: tuple[Solution, dict[str, str], dict[str, str]],
) -> None:
    """Exchange real approval proof without a browser cookie and reject replay."""
    # Arrange
    solution, _, exchange = authorization
    code_hash = hashlib.sha256(exchange["code"].encode()).hexdigest()
    async with session_scope() as session:
        codes = await session.scalars(select(MCPCode))
        assert [code.hash for code in codes.all()] == [code_hash]

    # Act
    response = await client.post("/api/v1/mcp/token", data=exchange)
    replay = await client.post("/api/v1/mcp/token", data=exchange)

    # Assert
    assert response.status_code == HTTPStatus.OK, response.text
    credential = response.json()["access_token"]
    access_hash = hashlib.sha256(credential.encode()).hexdigest()
    assert response.json() == {"access_token": credential, "token_type": "Bearer", "expires_in": 2592000, "scope": "mcp"}
    assert response.headers["cache-control"] == "no-store"
    assert replay.status_code == HTTPStatus.BAD_REQUEST
    assert replay.json()["error"] == "invalid_grant"
    async with session_scope() as session:
        grants = await session.scalars(select(MCPToken))

        # Storage retains only the opaque token digest.
        grant = grants.one()
        assert grant.hash == access_hash
        assert grant.solution_ids == [str(solution.id)]
        assert grant.organization_id == solution.organization_id
        assert await session.get(MCPCode, code_hash) is None
    listing = await clients[0].get("/api/v1/mcp/tokens")
    assert len(listing.json()) == 1
    assert "hash" not in listing.json()[0]
    assert credential not in listing.text


MISMATCHED_BINDINGS = [("code_verifier", "x" * 43), ("client_id", str(UUID(int=2))), ("redirect_uri", "https://attacker.example/callback")]


@pytest.mark.parametrize(("field", "value"), MISMATCHED_BINDINGS)
async def test_mcp_exchange_rejects_mismatched_bindings(
    client: httpx2.AsyncClient,
    authorization: tuple[Solution, dict[str, str], dict[str, str]],
    field: str,
    value: str,
) -> None:
    """Require the exact approved client, callback, and PKCE verifier."""
    # Act
    _, _, exchange = authorization
    invalid = await client.post("/api/v1/mcp/token", data={**exchange, field: value})
    valid = await client.post("/api/v1/mcp/token", data=exchange)

    # Assert
    assert invalid.status_code == HTTPStatus.BAD_REQUEST
    assert invalid.json()["error"] == "invalid_grant"
    assert valid.status_code == HTTPStatus.OK


async def test_mcp_exchange_rejects_per_solution_audiences_without_consuming_code(
    client: httpx2.AsyncClient,
    clients: tuple[httpx2.AsyncClient, httpx2.AsyncClient, httpx2.AsyncClient],
    users: tuple[User, User, User],
    authorization: tuple[Solution, dict[str, str], dict[str, str]],
) -> None:
    """Reject retired per-Solution resources without consuming platform authorization proof."""
    # Arrange
    _, request, exchange = authorization
    organization = await create_organization(users[0])
    other_solution = await create_solution(organization, name="other-solution", catalog=IDENTITY_CATALOG)
    other_resource = f"{env.PUBLIC_URL}/api/v1/solutions/{other_solution.id}/proxy/mcp"
    consent = await clients[0].get("/api/v1/mcp/consent", params=request)
    assert consent.status_code == HTTPStatus.OK, consent.text
    assert str(other_solution.id) in {choice["id"] for choice in consent.json()["solutions"]}

    # Act
    invalid = await client.post("/api/v1/mcp/token", data={**exchange, "resource": other_resource})
    valid = await client.post("/api/v1/mcp/token", data=exchange)

    # Assert
    assert invalid.status_code == HTTPStatus.BAD_REQUEST
    assert invalid.json()["error"] == "invalid_target"
    assert valid.status_code == HTTPStatus.OK, valid.text


@pytest.mark.parametrize(
    "callback",
    ["http://public.example/cb", "https://user:password@client.example/cb", "https://client.example/cb#fragment", "javascript:alert(1)"],
)
async def test_mcp_registration_rejects_unsafe_callbacks(client: httpx2.AsyncClient, callback: str) -> None:
    """Reject unsafe redirect destinations at the registration boundary."""
    response = await client.post("/api/v1/mcp/register", json={"redirect_uris": [callback]})
    assert response.status_code == HTTPStatus.BAD_REQUEST
    assert response.json()["error"] == "invalid_client_metadata"


async def test_mcp_consent_rejects_unregistered_callbacks_and_untrusted_origins(
    clients: tuple[httpx2.AsyncClient, httpx2.AsyncClient, httpx2.AsyncClient],
    authorization_request: tuple[Solution, dict[str, str]],
) -> None:
    """Keep explicit consent inside the same-origin browser trust boundary."""
    # Act
    solution, request = authorization_request
    selection = {"organization_id": str(solution.organization_id), "solution_ids": [str(solution.id)]}
    bad_callback = await clients[0].post("/api/v1/mcp/consent", json={**request, "redirect_uri": "https://evil.example", "approve": True})
    bad_origin = await clients[0].post("/api/v1/mcp/consent", json={**request, "approve": True}, headers={"origin": "https://evil.example"})
    unauthorized = await clients[1].post("/api/v1/mcp/consent", json={**request, **selection, "approve": True})
    denied = await clients[0].post("/api/v1/mcp/consent", json={**request, "approve": False})

    # Assert
    assert bad_callback.status_code == HTTPStatus.BAD_REQUEST
    assert bad_origin.status_code == HTTPStatus.FORBIDDEN
    assert unauthorized.status_code == HTTPStatus.FORBIDDEN
    query = parse_qs(urlsplit(denied.json()["url"]).query)
    assert query["error"] == ["access_denied"]
    assert "code" not in query

    # Rejected and declined consent must not persist reusable authorization proof.
    async with session_scope() as session:
        codes = await session.scalars(select(MCPCode))
        assert codes.all() == []
        grants = await session.scalars(select(MCPToken))
        assert grants.all() == []


async def test_mcp_bearer_is_limited_to_its_resource_and_cannot_authenticate_platform_routes(
    client: httpx2.AsyncClient,
    authorization: tuple[Solution, dict[str, str], dict[str, str]],
) -> None:
    """Admit the scoped token only to the approved MCP endpoint, without browser cookies."""
    # Arrange
    solution, _, exchange = authorization
    issued = await client.post("/api/v1/mcp/token", data=exchange)
    headers = {**MCP_HEADERS, "authorization": f"Bearer {issued.json()['access_token']}"}

    # Act
    admitted = await client.post("/api/v1/mcp", headers=headers, json=LIST_TOOLS)
    wrong_resource = await client.post(f"/api/v1/solutions/{UUID(int=2)}/proxy/mcp", headers=headers)
    other_path = await client.get(f"/api/v1/solutions/{solution.id}/proxy/api/data", headers=headers)
    profile = await client.get("/api/v1/me", headers=headers)

    # Assert
    assert admitted.status_code == HTTPStatus.OK
    assert admitted.json()["result"]["tools"] == []
    assert wrong_resource.status_code == HTTPStatus.UNAUTHORIZED
    assert other_path.status_code == HTTPStatus.UNAUTHORIZED
    assert profile.status_code == HTTPStatus.UNAUTHORIZED


@pytest.mark.parametrize("invalidation", ["expiry", "revoke", "membership", "password", "deleted-account"])
async def test_mcp_grants_recheck_expiry_revocation_identity_and_permissions(
    client: httpx2.AsyncClient,
    users: tuple[User, User, User],
    authorization: tuple[Solution, dict[str, str], dict[str, str]],
    invalidation: str,
) -> None:
    """Prevent long-lived client access from surviving credential or membership invalidation."""
    # Arrange
    _solution, request, exchange = authorization
    issued = await client.post("/api/v1/mcp/token", data=exchange)
    credential = issued.json()["access_token"]

    # Invalidate the issued grant through real storage or the standard client revocation endpoint.
    if invalidation == "revoke":
        response = await client.post("/api/v1/mcp/revoke", data={"token": credential, "client_id": request["client_id"]})
        assert response.status_code == HTTPStatus.OK
    else:
        async with session_scope() as session:
            # Invalidate a previously accepted token through persisted grant state.
            if invalidation == "expiry":
                grant = await session.scalar(select(MCPToken))
                assert grant is not None
                grant.expires_at = datetime.now(UTC) - timedelta(seconds=1)

            # Revoked membership invalidates access independently of token expiry.
            elif invalidation == "membership":
                await session.execute(delete(UserOrganization).where(col(UserOrganization.user_id) == users[0].id))
            else:
                user = await session.get(User, users[0].id)
                assert user is not None

                # Password replacement invalidates the grant's captured fingerprint.
                if invalidation == "password":
                    user.password = await passwords.hash_password(secrets.token_urlsafe(32))
                else:
                    user.deleted_at = datetime.now(UTC)
            await session.commit()

    # Act and Assert
    response = await client.post("/api/v1/mcp", headers={**MCP_HEADERS, "authorization": f"Bearer {credential}"}, json=LIST_TOOLS)
    assert response.status_code == (HTTPStatus.OK if invalidation == "membership" else HTTPStatus.UNAUTHORIZED)
    if invalidation == "membership":
        assert response.json()["result"]["tools"] == []


async def test_mcp_client_revocation_cannot_revoke_another_clients_grant(
    client: httpx2.AsyncClient,
    authorization: tuple[Solution, dict[str, str], dict[str, str]],
) -> None:
    """Keep client-bound grants intact when another registered client requests revocation."""
    # Arrange
    solution, request, exchange = authorization
    issued = await client.post("/api/v1/mcp/token", data=exchange)
    assert issued.status_code == HTTPStatus.OK, issued.text
    credential = issued.json()["access_token"]
    registration = await client.post("/api/v1/mcp/register", json={"redirect_uris": ["https://other-client.example/callback"]})
    assert registration.status_code == HTTPStatus.CREATED, registration.text
    other_client_id = registration.json()["client_id"]

    # Act
    rejected = await client.post("/api/v1/mcp/revoke", data={"token": credential, "client_id": other_client_id})

    # Assert
    assert rejected.status_code == HTTPStatus.OK
    async with session_scope() as session:
        grant = await session.scalar(select(MCPToken).where(col(MCPToken.hash) == mcp.digest(credential)))
        assert grant is not None
        assert str(grant.client_id) == request["client_id"]
        assert grant.solution_ids == [str(solution.id)]

    # Verify the owning client's otherwise identical request removes the persisted grant.
    revoked = await client.post("/api/v1/mcp/revoke", data={"token": credential, "client_id": request["client_id"]})
    assert revoked.status_code == HTTPStatus.OK
    async with session_scope() as session:
        assert await session.scalar(select(MCPToken).where(col(MCPToken.hash) == mcp.digest(credential))) is None


async def test_mcp_browser_revocation_is_owner_only(
    client: httpx2.AsyncClient,
    clients: tuple[httpx2.AsyncClient, httpx2.AsyncClient, httpx2.AsyncClient],
    authorization: tuple[Solution, dict[str, str], dict[str, str]],
) -> None:
    """Allow browser users to revoke their grants without exposing other users' credentials."""
    # Arrange
    _solution, _, exchange = authorization
    issued = await client.post("/api/v1/mcp/token", data=exchange)
    assert issued.status_code == HTTPStatus.OK, issued.text
    listing = await clients[0].get("/api/v1/mcp/tokens")
    assert listing.status_code == HTTPStatus.OK
    grant_id = listing.json()[0]["id"]
    headers = {**MCP_HEADERS, "authorization": f"Bearer {issued.json()['access_token']}"}

    # Act and Assert
    other_listing = await clients[1].get("/api/v1/mcp/tokens")
    assert other_listing.status_code == HTTPStatus.OK
    assert other_listing.json() == []
    other_revocation = await clients[1].delete(f"/api/v1/mcp/tokens/{grant_id}")
    assert other_revocation.status_code == HTTPStatus.NO_CONTENT
    async with session_scope() as session:
        assert await session.get(MCPToken, UUID(grant_id)) is not None
    assert (await client.post("/api/v1/mcp", headers=headers, json=LIST_TOOLS)).status_code == HTTPStatus.OK
    owner_revocation = await clients[0].delete(f"/api/v1/mcp/tokens/{grant_id}")

    # The token owner can revoke the grant independently of the client.
    assert owner_revocation.status_code == HTTPStatus.NO_CONTENT
    async with session_scope() as session:
        assert await session.get(MCPToken, UUID(grant_id)) is None
    assert (await client.post("/api/v1/mcp", headers=headers, json=LIST_TOOLS)).status_code == HTTPStatus.UNAUTHORIZED


@pytest_asyncio.fixture
async def oauth_solutions(
    authorization: tuple[Solution, dict[str, str], dict[str, str]],
) -> tuple[Solution, Solution, Solution, Solution]:
    """Create colliding running, unavailable, and unselected tool catalogs.

    Returns:
        The original, second, unavailable, and unselected Solutions.

    """
    # Make the approved Solution ready without deploying external Kubernetes resources.
    solution, _, _ = authorization
    secret = secrets.token_urlsafe(32)
    async with session_scope() as session:
        persisted = await session.get(Solution, solution.id)
        assert persisted is not None
        persisted.status = Status.running
        persisted.secrets = {"LONGLINK_IDENTITY_SECRET": secret}
        solution = persisted
        organization = await session.get(Organization, solution.organization_id)
        assert organization is not None
        organization.database_state = DatabaseState.available
        await session.commit()
    second_secret = secrets.token_urlsafe(32)
    second = await create_solution(
        organization,
        name="second",
        runtime_secrets={"LONGLINK_IDENTITY_SECRET": second_secret},
        catalog=IDENTITY_CATALOG,
    )
    unavailable = await create_solution(organization, name="unavailable", catalog=IDENTITY_CATALOG)
    unselected = await create_solution(organization, name="unselected", catalog=IDENTITY_CATALOG)
    async with session_scope() as session:
        persisted = await session.get(Solution, second.id)
        assert persisted is not None
        persisted.status = Status.running
        await session.commit()
    return solution, second, unavailable, unselected


@pytest.fixture
def oauth_runtimes(
    oauth_solutions: tuple[Solution, Solution, Solution, Solution],
    monkeypatch: pytest.MonkeyPatch,
) -> tuple[Starlette, Starlette]:
    """Route isolated MCP applications behind the real signed gateway boundary.

    Returns:
        The MCP servers whose lifespans belong to the calling test task.

    """
    solution, second, _, _ = oauth_solutions
    sdk = gateway.create_runtime(solution.secrets["LONGLINK_IDENTITY_SECRET"], IDENTITY_CATALOG)
    other_sdk = gateway.create_runtime(second.secrets["LONGLINK_IDENTITY_SECRET"], IDENTITY_CATALOG)
    first_transport = httpx2.ASGITransport(app=sdk)
    second_transport = httpx2.ASGITransport(app=other_sdk)

    async def route(_transport: object, upstream_request: httpx2.Request) -> httpx2.Response:
        """Retain signed request verification while replacing network I/O.

        Returns:
            The MCP response selected by the signed gateway host.

        """
        host = upstream_request.headers["host"]
        if host == namespace.solution_hostname(solution.organization_id, solution.id):
            return await first_transport.handle_async_request(upstream_request)
        assert host == namespace.solution_hostname(solution.organization_id, second.id)
        return await second_transport.handle_async_request(upstream_request)

    monkeypatch.setattr(httpx2.AsyncHTTPTransport, "handle_async_request", route)
    return sdk, other_sdk


@pytest_asyncio.fixture
async def oauth_tool_client(
    client: httpx2.AsyncClient,
    clients: tuple[httpx2.AsyncClient, httpx2.AsyncClient, httpx2.AsyncClient],
    authorization: tuple[Solution, dict[str, str], dict[str, str]],
    oauth_solutions: tuple[Solution, Solution, Solution, Solution],
) -> httpx2.AsyncClient:
    """Exchange real consent and negotiate a protected MCP session.

    Returns:
        The MCP client carrying the issued bearer credential and negotiated protocol.

    """
    solution, second, unavailable, _ = oauth_solutions
    _, request, exchange = authorization
    approval = await clients[0].post(
        "/api/v1/mcp/consent",
        json={
            **request,
            "approve": True,
            "organization_id": str(solution.organization_id),
            "solution_ids": [str(solution.id), str(second.id), str(unavailable.id)],
        },
    )
    assert approval.status_code == HTTPStatus.OK, approval.text
    exchange["code"] = parse_qs(urlsplit(approval.json()["url"]).query)["code"][0]
    issued = await client.post("/api/v1/mcp/token", data=exchange)

    # Use the credential returned by the real authorization-code exchange.
    assert issued.status_code == HTTPStatus.OK, issued.text

    path = "/api/v1/mcp"
    headers = {"authorization": f"Bearer {issued.json()['access_token']}", "accept": "application/json, text/event-stream"}

    # Negotiate the MCP session before discovering and invoking the protected tool.
    initialized = await client.post(
        path,
        headers=headers,
        json={
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": {"protocolVersion": "2025-11-25", "capabilities": {}, "clientInfo": {"name": "oauth-test", "version": "1"}},
        },
    )
    assert initialized.status_code == HTTPStatus.OK, initialized.text
    assert "mcp-session-id" not in initialized.headers

    # Subsequent calls must use the protocol actually negotiated by initialization.
    headers["mcp-protocol-version"] = initialized.json()["result"]["protocolVersion"]

    # Continue the negotiated MCP session before invoking tools.
    ready = await client.post(path, headers=headers, json={"jsonrpc": "2.0", "method": "notifications/initialized"})
    assert ready.status_code == HTTPStatus.ACCEPTED, ready.text
    client.headers.update(headers)
    return client


async def test_oauth_mcp_session_discovers_and_calls_real_sdk_tools(
    users: tuple[User, User, User],
    oauth_solutions: tuple[Solution, Solution, Solution, Solution],
    oauth_tool_client: httpx2.AsyncClient,
    oauth_runtimes: tuple[Starlette, Starlette],
) -> None:
    """Invoke colliding tool names with signed user identity and no browser credentials."""
    # Arrange
    solution, _, _, _ = oauth_solutions

    async with (
        oauth_runtimes[0].router.lifespan_context(oauth_runtimes[0]),
        oauth_runtimes[1].router.lifespan_context(oauth_runtimes[1]),
    ):
        # Act
        discovery = await oauth_tool_client.post("/api/v1/mcp", json=LIST_TOOLS)

        # Assert
        assert discovery.status_code == HTTPStatus.OK, discovery.text
        tools = discovery.json()["result"]["tools"]
        assert len({tool["name"] for tool in tools}) == len(tools)
        assert sorted(tool["title"] for tool in tools) == sorted([f"{solution.name}: Current Identity", "second: Current Identity"])
        for tool in tools:
            result = await oauth_tool_client.post(
                "/api/v1/mcp",
                json={"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": tool["name"], "arguments": {}}},
            )
            assert result.status_code == HTTPStatus.OK, result.text
            assert result.json()["result"]["structuredContent"] == {"user": str(users[0].id), "authorization": None, "cookie": None}


async def test_oauth_mcp_session_enforces_live_consent_and_permissions(
    clients: tuple[httpx2.AsyncClient, httpx2.AsyncClient, httpx2.AsyncClient],
    users: tuple[User, User, User],
    oauth_solutions: tuple[Solution, Solution, Solution, Solution],
    oauth_tool_client: httpx2.AsyncClient,
    oauth_runtimes: tuple[Starlette, Starlette],
) -> None:
    """Apply consent narrowing and permission revocation to the same negotiated session."""
    # Arrange
    solution, second, _, unselected = oauth_solutions
    async with (
        oauth_runtimes[0].router.lifespan_context(oauth_runtimes[0]),
        oauth_runtimes[1].router.lifespan_context(oauth_runtimes[1]),
    ):
        response = await oauth_tool_client.post("/api/v1/mcp", json=LIST_TOOLS)
        tools = response.json()["result"]["tools"]
        grant_id = (await clients[0].get("/api/v1/mcp/tokens")).json()[0]["id"]

        # Act and Assert
        response = await clients[0].patch(
            f"/api/v1/mcp/tokens/{grant_id}",
            json={"solution_ids": [str(solution.id), str(second.id), str(unselected.id)]},
        )
        assert response.status_code == HTTPStatus.FORBIDDEN
        response = await clients[1].patch(f"/api/v1/mcp/tokens/{grant_id}", json={"solution_ids": [str(second.id)]})
        assert response.status_code == HTTPStatus.NOT_FOUND
        response = await clients[0].patch(f"/api/v1/mcp/tokens/{grant_id}", json={"solution_ids": [str(second.id)]})
        assert response.status_code == HTTPStatus.NO_CONTENT
        response = await oauth_tool_client.post("/api/v1/mcp", json=LIST_TOOLS)
        remaining = response.json()["result"]["tools"]
        assert [tool["title"] for tool in remaining] == ["second: Current Identity"]
        removed = next(tool for tool in tools if tool["name"] != remaining[0]["name"])
        response = await oauth_tool_client.post(
            "/api/v1/mcp",
            json={"jsonrpc": "2.0", "id": 4, "method": "tools/call", "params": {"name": removed["name"]}},
        )
        assert response.json()["result"]["isError"] is True

        async with session_scope() as session:
            access = await session.get(SolutionMemberAccess, (users[0].id, second.id))
            assert access is not None
            access.role = None
            await session.commit()
        response = await oauth_tool_client.post("/api/v1/mcp", json=LIST_TOOLS)
        assert response.json()["result"]["tools"] == []
        response = await oauth_tool_client.post(
            "/api/v1/mcp",
            json={"jsonrpc": "2.0", "id": 5, "method": "tools/call", "params": {"name": remaining[0]["name"]}},
        )
        assert response.json()["result"]["isError"] is True


@pytest_asyncio.fixture
async def mcp_gateway(users: tuple[User, User, User], monkeypatch: pytest.MonkeyPatch) -> tuple[Solution, Starlette]:
    """Route the external gateway transport into a test MCP server.

    Returns:
        The deployed test Solution and its isolated MCP server.

    """
    # Create valid persisted runtime state without contacting Kubernetes.
    secret = secrets.token_urlsafe(32)
    organization = await create_organization(users[0])
    solution = await create_solution(organization, runtime_secrets={"LONGLINK_IDENTITY_SECRET": secret}, catalog=IDENTITY_CATALOG)
    async with session_scope() as session:
        organization.database_state = DatabaseState.available
        session.add(organization)
        persisted = await session.get(Solution, solution.id)
        assert persisted is not None
        persisted.status = Status.running
        await session.commit()

    # Route signed gateway requests into an isolated MCP application.
    sdk = gateway.create_runtime(secret, IDENTITY_CATALOG)
    transport = httpx2.ASGITransport(app=sdk)
    monkeypatch.setattr(httpx2.AsyncHTTPTransport, "handle_async_request", transport.handle_async_request)
    return solution, sdk


async def test_mcp_proxy_supports_session_initialization_discovery_and_invocation(
    clients: tuple[httpx2.AsyncClient, httpx2.AsyncClient, httpx2.AsyncClient],
    users: tuple[User, User, User],
    mcp_gateway: tuple[Solution, Starlette],
) -> None:
    """Retain the negotiated session through a complete legacy MCP tool invocation."""
    # Arrange
    solution, sdk = mcp_gateway
    client = clients[0]
    path = f"/api/v1/solutions/{solution.id}/proxy/mcp"
    headers = {"accept": "application/json, text/event-stream"}

    # Act
    async with sdk.router.lifespan_context(sdk):
        initialized = await client.post(
            path,
            headers=headers,
            json={
                "jsonrpc": "2.0",
                "id": 1,
                "method": "initialize",
                "params": {"protocolVersion": "2025-11-25", "capabilities": {}, "clientInfo": {"name": "proxy-tests", "version": "1"}},
            },
        )
        assert initialized.status_code == HTTPStatus.OK, initialized.text

        # Preserve session identity and protocol negotiation for subsequent calls.
        assert initialized.headers.get("mcp-session-id")
        headers["mcp-session-id"] = initialized.headers["mcp-session-id"]
        headers["mcp-protocol-version"] = initialized.json()["result"]["protocolVersion"]
        notification = await client.post(path, headers=headers, json={"jsonrpc": "2.0", "method": "notifications/initialized"})
        discovery = await client.post(path, headers=headers, json={"jsonrpc": "2.0", "id": 2, "method": "tools/list"})
        invocation = await client.post(
            path,
            headers=headers,
            json={"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "current_identity", "arguments": {}}},
        )

    # Assert
    assert notification.status_code == HTTPStatus.ACCEPTED, notification.text
    assert discovery.status_code == HTTPStatus.OK, discovery.text
    assert {tool["name"] for tool in discovery.json()["result"]["tools"]} == {"current_identity"}
    assert invocation.status_code == HTTPStatus.OK, invocation.text
    assert invocation.json()["result"]["structuredContent"] == {"user": str(users[0].id), "cookie": None, "authorization": None}


async def test_mcp_proxy_supports_current_protocol_without_a_session(
    clients: tuple[httpx2.AsyncClient, httpx2.AsyncClient, httpx2.AsyncClient],
    users: tuple[User, User, User],
    mcp_gateway: tuple[Solution, Starlette],
) -> None:
    """Forward single-exchange protocol metadata through discovery and tool invocation."""
    # Arrange
    solution, sdk = mcp_gateway
    path = f"/api/v1/solutions/{solution.id}/proxy/mcp"
    headers = {"accept": "application/json, text/event-stream", "mcp-protocol-version": "2026-07-28"}
    metadata = {"io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {}}

    # Act
    async with sdk.router.lifespan_context(sdk):
        discovery = await clients[0].post(
            path,
            headers={**headers, "mcp-method": "tools/list"},
            json={"jsonrpc": "2.0", "id": 1, "method": "tools/list", "params": {"_meta": metadata}},
        )
        invocation = await clients[0].post(
            path,
            # Supply protocol routing headers without changing the signed user identity.
            headers={**headers, "mcp-method": "tools/call", "mcp-name": "current_identity"},
            json={
                "jsonrpc": "2.0",
                "id": 2,
                "method": "tools/call",
                "params": {"name": "current_identity", "arguments": {}, "_meta": metadata},
            },
        )

    # Assert
    assert discovery.status_code == HTTPStatus.OK, discovery.text
    assert {tool["name"] for tool in discovery.json()["result"]["tools"]} == {"current_identity"}
    assert "mcp-session-id" not in discovery.headers
    assert invocation.status_code == HTTPStatus.OK, invocation.text
    assert invocation.json()["result"]["structuredContent"] == {"user": str(users[0].id), "cookie": None, "authorization": None}


async def test_mcp_proxy_explains_browser_navigation_without_a_session(
    clients: tuple[httpx2.AsyncClient, httpx2.AsyncClient, httpx2.AsyncClient],
    mcp_gateway: tuple[Solution, Starlette],
) -> None:
    """Explain an actual uninitialized MCP GET instead of leaking its JSON-RPC error."""
    # Arrange
    solution, sdk = mcp_gateway

    # Act
    async with sdk.router.lifespan_context(sdk):
        response = await clients[0].get(
            f"/api/v1/solutions/{solution.id}/proxy/mcp",
            headers={"accept": "text/html,application/xhtml+xml,*/*"},
        )

    # Assert
    assert response.status_code == HTTPStatus.BAD_REQUEST
    assert response.json() == {
        "detail": "This is an MCP endpoint, not a browser page. Connect using an MCP client to initialize a session.",
    }
    assert response.headers["cache-control"] == "no-store"
