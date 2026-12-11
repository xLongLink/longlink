from src import auth
from uuid import UUID
from typing import Annotated
from fastapi import Form, Query, Request, Response, APIRouter
from src.models import mcp as models
from urllib.parse import urlencode
from collections.abc import Callable, Sequence, Coroutine
from fastapi.routing import APIRoute
from src.environments import env
from fastapi.responses import JSONResponse, RedirectResponse
from sqlalchemy.engine import RowMapping
from fastapi.exceptions import RequestValidationError
from src.database.services import mcp
from src.database.models.mcp import MCPClient


class OAuthRoute(APIRoute):
    """Translate OAuth failures at this router's HTTP boundary, not in global application handlers."""

    def get_route_handler(self) -> Callable[[Request], Coroutine[None, None, Response]]:
        """Keep discovery validation and unrelated API error contracts unchanged.

        Returns:
            A route handler translating MCP OAuth errors without changing unrelated API responses.

        """
        handler = super().get_route_handler()

        async def handle(request: Request) -> Response:
            """Return standard OAuth errors without submitted credentials or internal diagnostics.

            Returns:
                The route response, or a non-cacheable OAuth error response with status 400.

            """
            try:
                return await handler(request)

            # Translate validation failures only for this versioned OAuth router.
            except RequestValidationError as exc:
                code = "invalid_client_metadata" if request.url.path == "/api/v1/mcp/register" else "invalid_request"
                description = "Invalid request parameters"

                # Identify rejected registration fields without exposing request values, callbacks, or credentials.
                if request.url.path == "/api/v1/mcp/register":
                    details = ", ".join(
                        f"{issue['loc'][1]} ({issue['type']})"
                        for issue in exc.errors()
                        if len(issue["loc"]) > 1 and issue["loc"][1] in models.ClientRegistration.model_fields
                    )

                    # Describe invalid fields without echoing submitted credentials.
                    description = f"Invalid client metadata: {details or 'request body'}"

            # Preserve the domain-authored OAuth error fields.
            except mcp.OAuthError as exc:
                code = exc.error
                description = exc.description

            # Return the selected public fields without constructing another exception.
            return JSONResponse(status_code=400, content={"error": code, "error_description": description}, headers={"Pragma": "no-cache"})

        return handle


router = APIRouter(prefix="/mcp", tags=["mcp"], route_class=OAuthRoute, responses={400: {"model": models.OAuthFailure}})


@router.post("/register", status_code=201, response_model=models.RegisteredClient)
async def register(session: auth.Session, payload: models.ClientRegistration) -> dict[str, object]:
    """Register immutable callbacks for a public client; registration grants no access.

    Returns:
        The validated registration fields and newly assigned client_id.

    """
    # Persist registration before returning its identifier and validated public metadata.
    client = MCPClient(name=payload.client_name, redirects=payload.redirect_uris)
    session.add(client)
    await session.commit()
    return {**payload.model_dump(), "client_id": client.id}


@router.get("/authorize", response_model=None)
async def authorize(session: auth.Session, request: Annotated[models.AuthorizationRequest, Query()]) -> RedirectResponse:
    """Validate the client request before navigating to first-party login and consent.

    Returns:
        A redirect to the first-party authorization page carrying the validated request.

    """
    # Validate the callback and audience before navigating to first-party approval.
    await mcp.validate_request(session, request)
    query = urlencode(request.model_dump(mode="json"))
    return RedirectResponse(f"{env.PUBLIC_URL}/mcp/authorize?{query}", status_code=302)


@router.get("/consent", response_model=models.Consent)
async def consent(
    session: auth.Session,
    user: auth.CurrentUser,
    request: Annotated[models.AuthorizationRequest, Query()],
) -> dict[str, object]:
    """Describe the registered callback and currently accessible Solutions.

    Returns:
        The client name, callback, selectable Solutions, and token lifetime for consent.

    """
    return await mcp.consent(session, user, request)


@router.post("/consent", response_model=models.AuthorizationRedirect)
async def approve(session: auth.Session, user: auth.CurrentUser, payload: models.Approval) -> dict[str, str]:
    """Issue one short-lived PKCE code only after an explicit same-origin browser decision.

    Returns:
        The registered callback URL containing the approval code or access-denied error.

    """
    # Persist approved proof before exposing the code; declined consent remains read-only.
    url = await mcp.approve(session, user, payload)
    if payload.approve:
        await session.commit()
    return {"url": url}


@router.post("/token", response_model=models.AccessToken)
async def exchange(session: auth.Session, response: Response, payload: Annotated[models.TokenExchange, Form()]) -> dict[str, str | int]:
    """Exchange a single-use code with exact client, resource, redirect, and PKCE binding.

    Returns:
        The access token, lifetime, and token type for the authorized grant.

    """
    # Commit code consumption and token issuance together before returning credentials.
    result = await mcp.exchange(session, payload)
    await session.commit()
    response.headers["Pragma"] = "no-cache"
    return result


@router.post("/revoke", status_code=200, response_model=None)
async def revoke(session: auth.Session, token: Annotated[str, Form(max_length=128)], client_id: Annotated[UUID, Form()]) -> Response:
    """Let a public client revoke its credential without exposing credential existence.

    Returns:
        An empty success response whether or not a matching credential existed.

    """
    # Persist client-bound revocation before acknowledging the request.
    await mcp.revoke(session, token, client_id)
    await session.commit()
    return Response()


@router.get("/tokens", response_model=list[models.TokenSummary])
async def tokens(session: auth.Session, user: auth.CurrentUser) -> Sequence[RowMapping]:
    """List the current user's revocation handles without exposing credentials.

    Returns:
        The user's unexpired connection summaries without token secrets.

    """
    return await mcp.tokens(session, user.id)


@router.get("/solutions", response_model=list[models.SolutionChoice])
async def choices(session: auth.Session, user: auth.CurrentUser) -> list[models.SolutionChoice]:
    """List the current user's selectable Solutions for connection management.

    Returns:
        Active Solutions with valid assigned endpoint permissions.

    """
    return await mcp.choices(session, user.id)


@router.patch("/tokens/{token_id}", status_code=204, response_model=None)
async def update_token(session: auth.Session, user: auth.CurrentUser, token_id: UUID, payload: models.GrantUpdate) -> None:
    """Narrow the current user's connected-app consent."""
    await mcp.update_token(session, user.id, token_id, payload)
    await session.commit()


@router.delete("/tokens/{token_id}", status_code=204, response_model=None)
async def delete_token(session: auth.Session, user: auth.CurrentUser, token_id: UUID) -> None:
    """Revoke only grants owned by the authenticated browser user."""
    # Persist owner-bound revocation before acknowledging the request.
    await mcp.delete_token(session, user.id, token_id)
    await session.commit()
