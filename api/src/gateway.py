import re
import ssl
import httpx2
import asyncio
import hashlib
import logging
import mcp_types
from mcp import MCPError
from uuid import UUID
from typing import Any
from fastapi import Request, HTTPException
from fastmcp import Client, FastMCP
from datetime import UTC
from longlink import identity
from pydantic import ValidationError
from contextlib import asynccontextmanager
from fastmcp.tools import Tool, ToolResult
from src.kubernetes import namespace
from src.models.mcp import SolutionChoice
from src.operations import hibernation
from collections.abc import Sequence, AsyncGenerator
from starlette.types import Send, Scope, ASGIApp, Receive
from src.environments import env
from longlink.database import audit, users
from fastmcp.exceptions import ToolError, ClientError, FastMCPError
from src.models.statuses import Status
from starlette.responses import JSONResponse
from src.database.session import session_scope
from src.database.services import mcp, permissions, organizations
from fastmcp.server.providers import Provider
from fastmcp.client.transports import StreamableHttpTransport
from fastmcp.utilities.versions import VersionSpec
from fastmcp.server.dependencies import get_http_request

logger = logging.getLogger(__name__)
MAX_BEARER_TOKEN_LENGTH = 128


class Authentication:
    """Require a fresh platform grant for every MCP HTTP request."""

    def __init__(self, app: ASGIApp) -> None:
        """Keep bearer authentication outside the protocol server."""
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        """Bind the user and consent to this request, never to a shared session."""
        request = Request(scope)
        authorization = request.headers.get("authorization", "")
        scheme, _, credential = authorization.partition(" ")
        async with session_scope() as session:
            principal = (
                await mcp.authenticate(session, credential)
                if scheme.lower() == "bearer" and 0 < len(credential) <= MAX_BEARER_TOKEN_LENGTH
                else None
            )
        if principal is None:
            challenge = f'Bearer resource_metadata="{env.PUBLIC_URL}/.well-known/oauth-protected-resource/api/v1/mcp", scope="mcp"'
            if authorization:
                challenge += ', error="invalid_token"'
            response = JSONResponse(
                {"detail": "Not authenticated"},
                status_code=401,
                headers={"WWW-Authenticate": challenge, "Cache-Control": "no-store"},
            )
            await response(scope, receive, send)
            return
        user, grant = principal
        request.state.user = user
        request.state.mcp_grant = grant
        with audit.actor(user.id):
            await self.app(scope, receive, send)


@asynccontextmanager
async def upstream(solution_id: UUID) -> AsyncGenerator[tuple[Client, set[str]]]:
    """Connect only to a consented, currently authorized Solution through trusted compute TLS.

    Yields:
        The connected MCP client and endpoint keys allowed by the current runtime role.

    Raises:
        HTTPException: With status 403 for absent consent or access, or 503 for an unavailable runtime or gateway.

    """
    request = get_http_request()
    user = request.state.user
    grant = request.state.mcp_grant
    if str(solution_id) not in grant.solution_ids:
        raise HTTPException(status_code=403, detail="Solution access required")
    async with session_scope() as session:
        solution, registry, catalog, role = await organizations.solution_runtime_access(session, user.id, solution_id)
        if solution.organization_id != grant.organization_id:
            raise HTTPException(status_code=403, detail="Solution access required")
        if solution.status != Status.running:
            raise HTTPException(status_code=503, detail="Solution is not ready")
        definition, role = permissions.validate_runtime_role(catalog, role)
        access = definition.access(role)
        allowed = {definition.endpoints[index].key for index in access.endpoints}
        secret = solution.secrets.get("LONGLINK_IDENTITY_SECRET")
        if not secret:
            raise HTTPException(status_code=503, detail="Solution gateway is not ready")
        headers = {
            "host": namespace.solution_hostname(solution.organization_id, solution.id),
            "x-longlink-identity": identity.create_identity_token(
                users.User.model_validate(user, update={"updated_at": user.updated_at.replace(tzinfo=UTC)}),
                secret,
                access,
            ),
        }
        transport = _upstream_transport(
            registry.gateway_url,
            headers,
            ssl.create_default_context(cadata=registry.gateway_certificate),
        )
        organization_id = solution.organization_id
    await hibernation.ensure_ready(organization_id)

    client = Client(transport, timeout=120, init_timeout=10, cache=False)
    async with client:
        yield client, allowed


def _upstream_transport(gateway_url: str, headers: dict[str, str], tls: ssl.SSLContext) -> StreamableHttpTransport:
    """Construct isolated MCP transport using the already-verified compute trust context.

    Returns:
        The gateway transport with redirects and ambient credentials disabled.

    """

    def http_client(
        headers: dict[str, str] | None = None,
        timeout: httpx2.Timeout | None = None,
        auth: httpx2.Auth | None = None,
        **_kwargs: object,
    ) -> httpx2.AsyncClient:
        """Never follow redirects or inherit browser credentials and workstation proxies.

        Returns:
            An isolated HTTP client verifying the persisted compute CA.

        """
        return httpx2.AsyncClient(headers=headers, verify=tls, follow_redirects=False, trust_env=False, timeout=timeout or 120.0, auth=auth)

    return StreamableHttpTransport(f"{gateway_url.rstrip('/')}/mcp", headers=headers, httpx_client_factory=http_client)


def tool_name(solution_id: UUID, name: str) -> str:
    """Keep tool identities stable across renames of Solutions and distinct across catalogs.

    Returns:
        The sanitized tool prefix, original-name digest, and owning Solution UUID.

    """
    digest = hashlib.sha256(name.encode()).hexdigest()[:16]
    prefix = re.sub(r"[^A-Za-z0-9_.-]", "_", name[:14])
    return f"{prefix}_{digest}_{solution_id.hex}"


class SolutionTool(Tool):
    """Invoke an explicitly exposed operation without a universal executor."""

    solution_id: UUID
    original_name: str

    async def run(self, arguments: dict[str, Any]) -> ToolResult:
        """Recheck current Solution admission and preserve the upstream MCP result.

        Returns:
            The upstream tool result converted to FastMCP's result representation.

        Raises:
            ToolError: If admission, transport, timeout, or upstream execution fails.

        """
        try:
            async with asyncio.timeout(120), upstream(self.solution_id) as (client, _allowed):
                result = await client.call_tool_mcp(self.original_name, arguments)
                return ToolResult.from_mcp_result(result)
        except Exception as exc:
            msg = "The Solution could not complete the request. Check its availability and your access."
            raise ToolError(msg) from exc


def _catalog_tools(remote: Sequence[mcp_types.Tool], allowed: set[str], solution_id: UUID, name: str) -> list[Tool]:
    """Project only granted tools and reject ambiguous upstream names.

    Returns:
        The allowed tools, or an empty list if their exposed names collide.

    """
    tools: list[Tool] = []
    names: set[str] = set()
    for tool in remote:
        operation = (tool.meta or {}).get("longlink")
        if not isinstance(operation, dict) or f"{operation.get('method')} {operation.get('path')}" not in allowed:
            continue
        exposed = tool_name(solution_id, tool.name)
        if exposed in names:
            logger.warning("MCP catalog unavailable for Solution %s", solution_id)
            return []
        names.add(exposed)
        tools.append(
            SolutionTool(
                name=exposed,
                title=f"{name}: {tool.title or tool.name}",
                description=f"{name}: {tool.description or tool.name}",
                parameters=tool.input_schema,
                output_schema=tool.output_schema,
                annotations=tool.annotations,
                solution_id=solution_id,
                original_name=tool.name,
            ),
        )
    return tools


async def solution_tools(solution_id: UUID, name: str) -> list[Tool]:
    """Isolate catalog failures and exclude operations outside the user's endpoint grants.

    Returns:
        The allowed Solution tools, or an empty list if discovery or catalog validation fails.

    """
    try:
        async with asyncio.timeout(15), upstream(solution_id) as (client, allowed):
            remote = await client.list_tools(max_pages=20)
        tools = _catalog_tools(remote, allowed, solution_id, name)
    except (HTTPException, OSError, httpx2.HTTPError, MCPError, ClientError, FastMCPError, RuntimeError, ValidationError):
        logger.warning("MCP catalog unavailable for Solution %s", solution_id)
        return []
    else:
        return tools


async def _consented_solutions(request: Request) -> Sequence[SolutionChoice]:
    """Select currently authorized Solutions within this request's consent.

    Returns:
        Accessible Solutions belonging to the granted Organization and explicit consent.

    """
    grant = request.state.mcp_grant
    async with session_scope() as session:
        available = await mcp.choices(session, request.state.user.id)
    return [choice for choice in available if choice.organization_id == grant.organization_id and str(choice.id) in grant.solution_ids]


class Solutions(Provider):
    """Source individual tools from the current request's consented Solutions."""

    @staticmethod
    async def _list_tools() -> Sequence[Tool]:
        """Build a request-local catalog; never cache one user's tools for another user.

        Returns:
            Tools from currently accessible consented Solutions, or an empty sequence outside an HTTP request.

        """
        try:
            request = get_http_request()
        except RuntimeError:
            return []
        selected = await _consented_solutions(request)
        limit = asyncio.Semaphore(4)

        async def discover(solution_id: UUID, name: str) -> list[Tool]:
            """Bound independent upstream catalog requests.

            Returns:
                The Solution's allowed tools, or an empty list when discovery fails.

            """
            async with limit:
                return await solution_tools(solution_id, name)

        catalogs = await asyncio.gather(*(discover(choice.id, choice.name) for choice in selected))
        return [tool for catalog in catalogs for tool in catalog]

    @staticmethod
    async def _get_tool(name: str, version: VersionSpec | None = None) -> Tool | None:
        """Resolve only the named Solution rather than rediscovering every upstream.

        Returns:
            The accessible tool matching the requested name and version, or None.

        """
        try:
            solution_id = UUID(hex=name.rsplit("_", 1)[-1])
        except ValueError:
            return None
        request = get_http_request()
        grant = request.state.mcp_grant
        if str(solution_id) not in grant.solution_ids:
            return None
        available = await _consented_solutions(request)
        choice = next((choice for choice in available if choice.id == solution_id), None)
        if choice is None:
            return None
        tools = await solution_tools(solution_id, choice.name)
        return next((tool for tool in tools if tool.name == name and (version is None or version.matches(tool.version))), None)


server = FastMCP("LongLink", providers=[Solutions()], mask_error_details=True, tasks=False)
app = server.http_app(path="/api/v1/mcp", json_response=True, stateless_http=True)
endpoint = Authentication(app)
