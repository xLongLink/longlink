import hmac
import base64
import hashlib
import secrets
from http import HTTPStatus
from uuid import UUID
from typing import cast
from fastapi import HTTPException
from datetime import UTC, datetime, timedelta
from sqlmodel import col
from src.utils import token
from sqlalchemy import delete, select
from src.models import mcp
from urllib.parse import urlsplit, parse_qsl, urlencode, urlunsplit
from collections.abc import Sequence
from src.environments import env
from sqlalchemy.engine import RowMapping, CursorResult
from src.database.services import permissions
from sqlalchemy.ext.asyncio import AsyncSession
from src.database.models.mcp import MCPCode, MCPToken, MCPClient
from src.database.models.users import User
from src.database.models.solutions import Solution
from src.database.models.association import UserOrganization
from src.database.models.permissions import PermissionCatalog, SolutionMemberAccess
from src.database.models.organizations import Organization

ACCESS_LIFETIME_SECONDS = 30 * 24 * 60 * 60


class OAuthError(Exception):
    """Report protocol errors without leaking database or credential details."""

    def __init__(self, error: str, description: str) -> None:
        """Retain the public OAuth error contract."""
        self.error = error
        self.description = description


def digest(credential: str) -> str:
    """Hash high-entropy authorization credentials for lookup without storing their plaintext.

    Returns:
        The credential's hexadecimal SHA-256 digest.

    """
    return hashlib.sha256(credential.encode()).hexdigest()


def resource() -> str:
    """Return the canonical audience for the LongLink connector.

    Returns:
        The public MCP resource URL.

    """
    return f"{env.PUBLIC_URL}/api/v1/mcp"


def validate_resource(value: str) -> None:
    """Reject foreign audiences and alternate paths or queries.

    Raises:
        OAuthError: If the requested resource differs from the canonical MCP audience.

    """
    if value != resource():
        msg = "invalid_target"
        raise OAuthError(msg, "The LongLink MCP resource is required")


def challenge(verifier: str) -> str:
    """Produce the standard S256 PKCE challenge.

    Returns:
        The unpadded URL-safe base64 SHA-256 challenge for the ASCII verifier.

    """
    return base64.urlsafe_b64encode(hashlib.sha256(verifier.encode("ascii")).digest()).decode().rstrip("=")


def redirect(uri: str, values: dict[str, str]) -> str:
    """Append OAuth response parameters only to a previously validated registered callback.

    Returns:
        The callback URL with the supplied response parameters and no fragment.

    """
    parsed = urlsplit(uri)
    query = urlencode([*parse_qsl(parsed.query, keep_blank_values=True), *values.items()])
    return urlunsplit((parsed.scheme, parsed.netloc, parsed.path, query, ""))


async def validate_request(session: AsyncSession, request: mcp.AuthorizationRequest) -> MCPClient:
    """Require an immutable registered callback and the exact platform audience.

    Returns:
        The registered client matching the authorization request.

    Raises:
        OAuthError: If the client, registered callback, or resource is invalid.

    """
    # Keep callback lookup and validation together before permitting any navigation.
    client = await session.get(MCPClient, request.client_id)
    if client is None or request.redirect_uri not in client.redirects:
        msg = "invalid_request"
        raise OAuthError(msg, "Unknown client or unregistered callback")
    validate_resource(request.resource)
    return client


async def choices(session: AsyncSession, user_id: UUID) -> list[mcp.SolutionChoice]:
    """List only active Solutions with an assigned, valid runtime role.

    Returns:
        Accessible Solutions with endpoint grants, ordered by Organization and Solution.

    Raises:
        HTTPException: If runtime-role validation fails with a status other than 403 or 409.

    """
    result = await session.execute(
        select(
            col(Solution.id),
            col(Solution.name),
            col(Solution.organization_id),
            col(Organization.name).label("organization_name"),
            col(PermissionCatalog.catalog),
            col(SolutionMemberAccess.role),
        )
        .join(Organization, col(Organization.id) == col(Solution.organization_id))
        .join(UserOrganization, col(UserOrganization.organization_id) == col(Organization.id))
        .join(PermissionCatalog, col(PermissionCatalog.revision_id) == col(Solution.deployed_revision_id))
        .join(
            SolutionMemberAccess,
            (col(SolutionMemberAccess.solution_id) == col(Solution.id)) & (col(SolutionMemberAccess.user_id) == user_id),
        )
        .where(col(Solution.deleted_at).is_(None), col(Organization.deleted_at).is_(None), col(UserOrganization.user_id) == user_id)
        .order_by(col(Organization.name), col(Solution.name), col(Solution.id)),
    )
    available = []
    for row in result:
        try:
            definition, role = permissions.validate_runtime_role(row.catalog, row.role)
        except HTTPException as exc:
            if exc.status_code not in {403, 409}:
                raise
            continue
        if not definition.access(role).endpoints:
            continue
        available.append(
            mcp.SolutionChoice(id=row.id, name=row.name, organization_id=row.organization_id, organization_name=row.organization_name),
        )
    return available


async def validate_selection(session: AsyncSession, user_id: UUID, organization_id: UUID, solution_ids: Sequence[UUID]) -> None:
    """Reject mixed tenants, duplicate choices, and access not held by the approving user.

    Raises:
        HTTPException: With status 403 if the selection is duplicated, crosses tenants, or lacks access.

    """
    requested = set(solution_ids)
    if not requested or len(requested) != len(solution_ids):
        raise HTTPException(status_code=403, detail="Solution access required")

    available = await choices(session, user_id)
    permitted = {choice.id for choice in available if choice.organization_id == organization_id}
    if not requested.issubset(permitted):
        raise HTTPException(status_code=403, detail="Solution access required")


async def authenticate(session: AsyncSession, credential: str) -> tuple[User, MCPToken] | None:
    """Resolve an unexpired platform grant without admitting it to browser APIs.

    Returns:
        The active user and unexpired grant, or None if either is unavailable.

    """
    grant = await session.scalar(select(MCPToken).where(col(MCPToken.hash) == digest(credential)))
    if grant is None or grant.resource != resource() or grant.expires_at <= datetime.now(UTC):
        return None

    # Password changes invalidate otherwise valid grants.
    user = await token.credential_user(session, grant.user_id, grant.fingerprint)
    if user is None:
        return None
    return user, grant


async def consent(session: AsyncSession, user: User, request: mcp.AuthorizationRequest) -> dict[str, object]:
    """Describe the client and current choices without granting access.

    Returns:
        The client name, registered callback, selectable Solutions, and access-token lifetime.

    """
    client = await validate_request(session, request)
    return {
        "client_name": client.name,
        "redirect_uri": request.redirect_uri,
        "solutions": await choices(session, user.id),
        "expires_in": ACCESS_LIFETIME_SECONDS,
    }


async def approve(session: AsyncSession, user: User, payload: mcp.Approval) -> str:
    """Recheck authorization and persist single-use PKCE proof for an explicit browser decision.

    Returns:
        The registered callback URL carrying an authorization code or access-denied error.

    Raises:
        HTTPException: With status 422 if approval omits the Organization, or when selection lacks access.

    """
    # Revalidate both the client callback and user permissions at the approval boundary.
    client = await validate_request(session, payload)
    if not payload.approve:
        return redirect(payload.redirect_uri, {"error": "access_denied", "state": payload.state})
    if payload.organization_id is None:
        raise HTTPException(status_code=422, detail="Select an Organization")
    await validate_selection(session, user.id, payload.organization_id, payload.solution_ids)

    # Expire stale proof and store only the hash of the new code in the same transaction.
    await session.execute(delete(MCPCode).where(col(MCPCode.expires_at) <= datetime.now(UTC)))
    await session.execute(delete(MCPToken).where(col(MCPToken.expires_at) <= datetime.now(UTC)))
    code = secrets.token_urlsafe(32)
    proof = MCPCode(
        hash=digest(code),
        user_id=user.id,
        client_id=client.id,
        organization_id=payload.organization_id,
        solution_ids=[str(solution_id) for solution_id in payload.solution_ids],
        resource=payload.resource,
        redirect_uri=payload.redirect_uri,
        # Bind the short-lived proof to PKCE and the user's current password.
        challenge=payload.code_challenge,
        fingerprint=token.password_fingerprint(user.password),
        expires_at=datetime.now(UTC) + timedelta(seconds=300),
    )
    session.add(proof)
    return redirect(payload.redirect_uri, {"code": code, "state": payload.state})


async def exchange(session: AsyncSession, payload: mcp.TokenExchange) -> dict[str, str | int]:
    """Atomically exchange valid PKCE proof for one hashed, resource-bound access credential.

    Returns:
        The plaintext access token and its lifetime in seconds.

    Raises:
        OAuthError: If the grant type, resource, code, PKCE proof, or current authorization is invalid.
        HTTPException: If current Solution access cannot be validated outside the translated error cases.

    """
    # Accept only the advertised grant and the exact local resource audience.
    if payload.grant_type != "authorization_code":
        msg = "unsupported_grant_type"
        raise OAuthError(msg, "Only authorization_code is supported")
    validate_resource(payload.resource)

    # Keep the proof lookup and complete binding validation together before consuming the code.
    proof = await session.get(MCPCode, digest(payload.code))
    if proof is None:
        msg = "invalid_grant"
        raise OAuthError(msg, "Invalid or expired authorization code")
    if (
        proof.expires_at <= datetime.now(UTC)
        or proof.client_id != payload.client_id
        or proof.resource != payload.resource
        or proof.redirect_uri != payload.redirect_uri
        # Compare PKCE proof without exposing timing differences.
        or not hmac.compare_digest(proof.challenge, challenge(payload.code_verifier))
    ):
        msg = "invalid_grant"
        raise OAuthError(msg, "Invalid or expired authorization code")

    # Previous approval cannot outlive the user's account, credential, or Organization permissions.
    user = await token.credential_user(session, proof.user_id, proof.fingerprint)
    if user is None:
        msg = "invalid_grant"
        raise OAuthError(msg, "Authorization is no longer valid")

    # Recheck access because membership can change after browser approval.
    try:
        await validate_selection(session, user.id, proof.organization_id, [UUID(value) for value in proof.solution_ids])
    except HTTPException as exc:
        # Only revoked access becomes an invalid grant; infrastructure errors propagate.
        if exc.status_code != HTTPStatus.FORBIDDEN:
            raise
        msg = "invalid_grant"
        raise OAuthError(msg, "Authorization is no longer valid") from exc

    # Exactly one overlapping exchange may consume this code and issue a token.
    consumed = cast(
        "CursorResult[tuple[object, ...]]",
        await session.execute(delete(MCPCode).where(col(MCPCode.hash) == proof.hash, col(MCPCode.expires_at) > datetime.now(UTC))),
    )
    if consumed.rowcount != 1:
        msg = "invalid_grant"
        raise OAuthError(msg, "Authorization code already used")

    # Return the opaque credential once and persist only its digest.
    credential = secrets.token_urlsafe(32)
    access = MCPToken(
        hash=digest(credential),
        user_id=user.id,
        client_id=payload.client_id,
        organization_id=proof.organization_id,
        solution_ids=proof.solution_ids,
        resource=payload.resource,
        fingerprint=proof.fingerprint,
        expires_at=datetime.now(UTC) + timedelta(seconds=ACCESS_LIFETIME_SECONDS),
    )

    # Persist the grant before returning its one-time plaintext credential.
    session.add(access)
    return {"access_token": credential, "expires_in": ACCESS_LIFETIME_SECONDS}


async def revoke(session: AsyncSession, credential: str, client_id: UUID) -> None:
    """Revoke the presented client credential without revealing whether it exists."""
    await session.execute(delete(MCPToken).where(col(MCPToken.hash) == digest(credential), col(MCPToken.client_id) == client_id))


async def tokens(session: AsyncSession, user_id: UUID) -> Sequence[RowMapping]:
    """Load only the current user's unexpired public revocation handles.

    Returns:
        The user's unexpired connection summaries without token secrets.

    """
    result = await session.execute(
        select(
            col(MCPToken.id),
            col(MCPToken.client_id),
            col(MCPClient.name).label("client_name"),
            col(MCPToken.expires_at),
            col(MCPToken.solution_ids),
            col(MCPToken.organization_id),
        )
        .join(MCPClient, col(MCPClient.id) == col(MCPToken.client_id))
        .where(col(MCPToken.user_id) == user_id, col(MCPToken.expires_at) > datetime.now(UTC)),
    )
    return result.mappings().all()


async def update_token(session: AsyncSession, user_id: UUID, token_id: UUID, payload: mcp.GrantUpdate) -> None:
    """Allow the owner to narrow consent; adding Solutions requires OAuth authorization.

    Raises:
        HTTPException: With status 404 for a missing owned connection or 403 when adding Solutions.

    """
    grant = await session.scalar(
        select(MCPToken)
        .where(col(MCPToken.id) == token_id, col(MCPToken.user_id) == user_id, col(MCPToken.expires_at) > datetime.now(UTC))
        .with_for_update()
        .execution_options(populate_existing=True),
    )
    if grant is None:
        raise HTTPException(status_code=404, detail="Connection not found")
    selected = [str(value) for value in payload.solution_ids]
    if len(set(selected)) != len(selected) or not set(selected).issubset(grant.solution_ids):
        raise HTTPException(status_code=403, detail="Reconnect to add Solutions")
    grant.solution_ids = selected


async def delete_token(session: AsyncSession, user_id: UUID, token_id: UUID) -> None:
    """Revoke only a grant owned by the requesting browser user."""
    await session.execute(delete(MCPToken).where(col(MCPToken.id) == token_id, col(MCPToken.user_id) == user_id))
