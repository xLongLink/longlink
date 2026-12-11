import ssl
import json
import httpx2
import asyncio
from src import auth
from http import HTTPStatus
from uuid import UUID
from typing import Annotated
from fastapi import Depends, Request, Response, APIRouter, HTTPException
from datetime import UTC
from longlink import identity
from contextlib import AsyncExitStack
from dataclasses import dataclass
from urllib.parse import quote
from src.kubernetes import namespace
from src.operations import hibernation
from collections.abc import AsyncIterator, AsyncGenerator
from fastapi.responses import JSONResponse, StreamingResponse
from longlink.database import users
from src.models.statuses import Status
from longlink.permissions import METHODS, Access
from src.database.services import permissions, organizations
from src.database.models.users import User
from src.database.models.computes import ComputeRegistry
from src.database.models.solutions import Solution

router = APIRouter()
BLOCKED_PROXY_CONTENT_TYPES = {"application/xhtml+xml", "image/svg+xml", "text/html"}
PROXY_REQUEST_TIMEOUT_SECONDS = 120
PROXY_RESPONSE_TIMEOUT_SECONDS = 30


async def runtime_scope() -> AsyncGenerator[AsyncExitStack]:
    """Keep runtime activity alive until FastAPI finishes sending the response.

    Yields:
        The resource stack whose contexts stay open until response transmission finishes.

    """
    async with AsyncExitStack() as stack:
        yield stack  # ruff: ignore[yield-in-context-manager-in-async-generator]


@dataclass
class ProxyRequest:
    """Keep the upstream path and resource lifetime with the incoming request."""

    request: Request
    runtime: Annotated[AsyncExitStack, Depends(runtime_scope, scope="request")]
    path: str = ""


@router.api_route("/solutions/{solution_id}/proxy", methods=sorted(METHODS), include_in_schema=False)
@router.api_route("/solutions/{solution_id}/proxy/{path:path}", methods=sorted(METHODS), include_in_schema=False)
async def proxy_solution_request(
    session: auth.Session,
    proxy: Annotated[ProxyRequest, Depends()],
    solution_id: UUID,
    user: auth.CurrentUser,
) -> Response:
    """Enforce Solution admission and sign scoped permissions before traffic enters its compute gateway.

    The API is the trust boundary: it injects authenticated identity and trusts only the persisted compute CA.

    Returns:
        The admitted runtime's proxied response.

    Raises:
        HTTPException: With status 503 if the Solution is not running.

    """
    # Release the request snapshot before independent runtime transactions begin.
    await session.commit()

    # Resolve fresh Solution access immediately before runtime admission; never reuse a stale snapshot.
    solution, registry, catalog, role = await organizations.solution_runtime_access(session, user.id, solution_id)

    # Report readiness explicitly; the frontend owns its loading presentation.
    if solution.status != Status.running:
        raise HTTPException(
            status_code=503,
            detail="Solution is not ready yet. Please try again shortly.",
            headers={"cache-control": "no-store"},
        )
    definition, role = permissions.validate_runtime_role(catalog, role)
    access = definition.access(role)
    await session.commit()

    # Share the transport boundary without changing authenticated member identity or grants.
    return await forward(proxy, solution, registry, user=user, access=access)


async def forward(
    proxy: ProxyRequest,
    solution: Solution,
    registry: ComputeRegistry,
    *,
    user: User | None,
    access: Access,
) -> Response:
    """Forward a request with exactly the caller's resolved identity and endpoint grants.

    Returns:
        The streamed upstream response, or a sanitized JSON upstream error response.

    Raises:
        HTTPException: With status 503 for missing gateway readiness or transport failure,
            504 for a request timeout, or 502 for an unsupported response content type.

    """
    # Preserve protocol metadata only for authenticated MCP transports.
    is_mcp = proxy.path.rstrip("/") == "mcp"
    identity_secret = solution.secrets.get("LONGLINK_IDENTITY_SECRET")
    if not identity_secret:
        raise HTTPException(status_code=503, detail="Solution gateway is not ready")

    # Wake only admitted traffic before contacting the compute gateway.
    await hibernation.ensure_ready(solution.organization_id)

    # Anonymous requests never persist a synthetic user profile in the runtime.
    profile = None
    if user is not None:
        profile = users.User.model_validate(user, update={"updated_at": user.updated_at.replace(tzinfo=UTC)})

    # Proxy authenticated API requests through the trusted HTTPS compute gateway boundary.
    try:
        async with asyncio.timeout(PROXY_REQUEST_TIMEOUT_SECONDS):
            upstream = await _acquire_response(
                proxy.request,
                registry,
                path=proxy.path,
                headers={
                    "host": namespace.solution_hostname(solution.organization_id, solution.id),
                    "x-longlink-identity": identity.create_identity_token(profile, identity_secret, access),
                },
                runtime=proxy.runtime,
            )

    # Keep transport failures behind stable browser-facing errors.
    except TimeoutError as exc:
        raise HTTPException(status_code=504, detail="Solution proxy request timed out") from exc
    except httpx2.HTTPError as exc:
        raise HTTPException(status_code=503, detail="Solution proxy request failed") from exc

    return await _proxy_response(proxy.request, upstream, is_mcp=is_mcp)


async def _acquire_response(
    request: Request,
    registry: ComputeRegistry,
    *,
    path: str,
    headers: dict[str, str],
    runtime: AsyncExitStack,
) -> httpx2.Response:
    """Acquire a streamed gateway response and transfer cleanup only after success.

    Returns:
        The open upstream response owned by the request's runtime stack.

    """
    async with AsyncExitStack() as acquisition:
        client = httpx2.AsyncClient(
            follow_redirects=False,
            trust_env=False,
            timeout=300.0,
            verify=ssl.create_default_context(cadata=registry.gateway_certificate),
        )
        acquisition.push_async_callback(client.aclose)
        upstream_request = _gateway_request(client, request, registry, path=path, headers=headers)
        upstream = await client.send(upstream_request, stream=True)
        acquisition.push_async_callback(upstream.aclose)
        resources = acquisition.pop_all()
        runtime.push_async_callback(resources.aclose)
    return upstream


def _gateway_request(
    client: httpx2.AsyncClient,
    request: Request,
    registry: ComputeRegistry,
    *,
    path: str,
    headers: dict[str, str],
) -> httpx2.Request:
    """Filter browser metadata and keep the request target within the trusted gateway.

    Returns:
        The streamed request carrying the platform-signed identity.

    """
    # Preserve body encoding without forwarding arbitrary browser headers.
    content_type = request.headers.get("content-type")
    if content_type is not None:
        headers["content-type"] = content_type

    # Keep negotiated sessions intact without forwarding bearer tokens or browser credentials.
    if path.rstrip("/") == "mcp":
        # MCP forwards an explicit allowlist, never arbitrary browser credentials.
        for name in ("accept", "mcp-session-id", "mcp-protocol-version", "mcp-method", "mcp-name", "last-event-id"):
            value = request.headers.get(name)

            # Missing optional negotiation headers remain absent upstream.
            if value is not None:
                headers[name] = value

    # Quote the decoded path so filename characters cannot become URL delimiters.
    suffix = quote(path, safe="/").encode("ascii")

    # Preserve raw query bytes while keeping the trusted gateway authority fixed.
    query = request.scope.get("query_string", b"")
    target = b"/" + suffix + (b"?" + query if query else b"")
    url = httpx2.URL(registry.gateway_url).copy_with(raw_path=target)

    # Build the upstream request with the original method and encoded request target.
    return client.build_request(request.method, url, content=request.stream(), headers=headers)


async def _proxy_response(request: Request, upstream: httpx2.Response, *, is_mcp: bool) -> Response:
    """Apply browser response policy while leaving cleanup to the request scope.

    Returns:
        A sanitized error or a streamed response with allowed headers.

    """
    # Normalize errors before checking successful response types or starting browser streaming.
    response_headers = {
        "cache-control": "no-store",
        "content-security-policy": "sandbox; default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        "x-content-type-options": "nosniff",
    }

    # Return only explicitly allowed MCP negotiation metadata to the authenticated client.
    if is_mcp:
        for name in ("mcp-session-id", "mcp-protocol-version"):
            value = upstream.headers.get(name)
            if value is not None:
                # Preserve only the negotiated protocol response header.
                response_headers[name] = value

    if upstream.status_code >= HTTPStatus.BAD_REQUEST:
        return await _error_response(request, upstream, response_headers, is_mcp=is_mcp)

    return _streaming_response(upstream, response_headers)


def _streaming_response(upstream: httpx2.Response, response_headers: dict[str, str]) -> StreamingResponse:
    """Allow safe file responses while blocking active browser documents.

    Returns:
        The upstream body streamed with validated content headers.

    Raises:
        HTTPException: With status 502 for an unsupported response content type.

    """
    response_content_type = upstream.headers.get("content-type")

    # Preserve browser file behavior without forwarding control characters or unknown dispositions.
    disposition = upstream.headers.get("content-disposition")
    if (
        disposition is not None
        and disposition.isascii()
        and disposition.isprintable()
        and disposition.partition(";")[0].strip().lower() in {"inline", "attachment"}
    ):
        response_headers["content-disposition"] = disposition

    # Keep active previews blocked and serve explicit active-document attachments only as inert bytes.
    if response_content_type is not None:
        if any(value.partition(";")[0].strip() in BLOCKED_PROXY_CONTENT_TYPES for value in response_content_type.lower().split(",")):
            if response_headers.get("content-disposition", "").partition(";")[0].strip().lower() != "attachment":
                raise HTTPException(status_code=502, detail="Solution proxy returned an unsupported content type")
            response_content_type = "application/octet-stream"
        response_headers["content-type"] = response_content_type

    async def response_content() -> AsyncIterator[bytes]:
        """Stream the upstream response and release network resources on completion.

        Yields:
            Upstream response body chunks until completion or cancellation.

        """
        # The request-scoped exit stack owns upstream resources through completion or disconnect.
        async with asyncio.timeout(PROXY_RESPONSE_TIMEOUT_SECONDS):
            async for chunk in upstream.aiter_bytes():
                yield chunk  # ruff: ignore[yield-in-context-manager-in-async-generator]

    return StreamingResponse(response_content(), status_code=upstream.status_code, headers=response_headers)


async def _public_error_detail(upstream: httpx2.Response) -> str | None:
    """Decode only a bounded, nonempty, UTF-8 public error detail.

    Returns:
        The public detail, or None for oversized diagnostics or an unexpected payload.

    """
    body = bytearray()
    async for chunk in upstream.aiter_bytes():
        if len(body) + len(chunk) > 64 * 1024:
            return None
        body.extend(chunk)
    payload = json.loads(body)
    if isinstance(payload, dict) and isinstance(payload.get("detail"), str) and payload["detail"].strip():
        payload["detail"].encode("utf-8")
        return payload["detail"]
    return None


async def _error_response(
    request: Request,
    upstream: httpx2.Response,
    response_headers: dict[str, str],
    *,
    is_mcp: bool,
) -> JSONResponse:
    """Sanitize upstream errors without taking ownership of their resources.

    Returns:
        The upstream status and allowed metadata with only a public error detail.

    """
    detail = "The Solution could not complete the request. Please try again later."

    # Explain browser navigation failures without exposing raw JSON-RPC diagnostics.
    if is_mcp and request.method == "GET" and upstream.status_code == HTTPStatus.BAD_REQUEST and not request.headers.get("mcp-session-id"):
        detail = "This is an MCP endpoint, not a browser page. Connect using an MCP client to initialize a session."

    # Only explicitly public JSON details cross the boundary; never forward raw diagnostics.
    try:
        async with asyncio.timeout(5):
            public_detail = await _public_error_detail(upstream)

    # Malformed or interrupted error bodies fall back to the generic public detail.
    except (TimeoutError, httpx2.HTTPError, ValueError, RecursionError):
        pass
    else:
        if public_detail is not None:
            detail = public_detail

    # Preserve actionable HTTP metadata, not upstream cookies or body-specific headers.
    for name in ("retry-after", "www-authenticate", "allow"):
        value = upstream.headers.get(name)
        if value is not None:
            response_headers[name] = value
    return JSONResponse(status_code=upstream.status_code, content={"detail": detail}, headers=response_headers)
