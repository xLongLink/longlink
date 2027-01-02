import jwt
import hmac
import secrets
from src import auth
from typing import Annotated
from fastapi import Body, Query, Cookie, Header, Request, Response, APIRouter, HTTPException, BackgroundTasks
from src.utils import mail, oauth, token, cookies, passwords
from src.database import audit
from sqlalchemy.exc import IntegrityError
from src.models.auth import (
    EmailPayload,
    TokenPayload,
    OAuthCallback,
    PasswordLogin,
    OAuthAvailability,
    RegistrationComplete,
    PasswordResetComplete,
)
from src.environments import env
from src.models.types import Email
from src.models.users import UserSummary
from fastapi.responses import RedirectResponse
from src.database.services import users
from sqlalchemy.ext.asyncio import AsyncSession
from src.database.models.users import User

router = APIRouter(tags=["auth"])

INVALID_REGISTRATION_LINK = "This registration link is invalid or expired. Request a new link to continue."
INVALID_RESET_LINK = "This password reset link is invalid or has expired. Please request a new one."


async def set_auth_session(session: AsyncSession, response: Response, user: User) -> None:
    """Commit pending account changes before publishing one authenticated browser session."""
    # Attribute pending account changes to the authenticated user.
    with audit.actor(user.id):
        await session.commit()

    # Publish authentication as a private, browser-only session only after persistence succeeds.
    cookies.set_browser_cookie(response, cookies.AUTH_COOKIE, token.create_auth_token(user), token.AUTH_SESSION_LIFETIME_SECONDS)


def oauth_failure_response() -> RedirectResponse:
    """Return a generic failed OAuth redirect after removing transient state.

    Returns:
        A sign-in failure redirect that clears the OAuth state cookie.

    """
    # Do not expose provider or account details through the browser-facing failure response.
    response = RedirectResponse(f"{env.PUBLIC_URL}/login?oauth_error=1", status_code=302)
    response.headers["Cache-Control"] = "no-store"
    cookies.delete_browser_cookie(response, cookies.OAUTH_STATE_COOKIE)
    return response


async def password_reset_user(session: AsyncSession, credential: str) -> User:
    """Resolve valid password-reset proof or return its stable client error.

    Returns:
        The active user authenticated by the reset credential.

    Raises:
        HTTPException: With status 400 if the reset link is invalid or stale.

    """
    # Convert invalid and expired credentials into one safe browser-facing response.
    try:
        return await token.password_reset_user(session, credential)
    except jwt.PyJWTError as exc:
        raise HTTPException(status_code=400, detail=INVALID_RESET_LINK) from exc


def registration_email(credential: str) -> Email:
    """Resolve valid registration proof or return its stable client error.

    Returns:
        The verified email carried by the registration credential.

    Raises:
        HTTPException: With status 400 if the registration link is invalid.

    """
    # Convert invalid and expired credentials into one safe browser-facing response.
    try:
        return token.registration_claims(credential)
    except jwt.PyJWTError as exc:
        raise HTTPException(status_code=400, detail=INVALID_REGISTRATION_LINK) from exc


@router.get("/auth/oauth", response_model=OAuthAvailability)
async def get_oauth_availability() -> dict[str, bool]:
    """Return which external sign-in providers have complete configuration.

    Returns:
        Availability flags for GitHub and Google sign-in.

    """
    # Expose provider availability without disclosing any confidential client credentials.
    return {"github": oauth.is_configured("github"), "google": oauth.is_configured("google")}


@router.get("/auth/oauth/{provider}", include_in_schema=False)
async def start_oauth_login(provider: oauth.OAuthProvider) -> RedirectResponse:
    """Start one provider sign-in flow with browser-bound state and PKCE proof.

    Returns:
        The provider authorization redirect with a browser-bound state cookie.

    Raises:
        HTTPException: With status 404 if the selected OAuth provider is not configured.

    """
    # Enabled providers require their complete server-only confidential client configuration.
    if not oauth.is_configured(provider):
        raise HTTPException(status_code=404, detail="OAuth provider is not configured")
    state = secrets.token_urlsafe(32)
    verifier = secrets.token_urlsafe(64)
    credential = token.create_oauth_state_token(provider, state, verifier)
    response = RedirectResponse(oauth.authorization_url(provider, state, verifier), status_code=302)

    # Store callback proof outside browser-readable storage and restrict it to OAuth endpoints.
    cookies.set_browser_cookie(response, cookies.OAUTH_STATE_COOKIE, credential, token.OAUTH_STATE_TOKEN_LIFETIME_SECONDS)
    return response


@router.get("/auth/oauth/{provider}/callback", response_class=RedirectResponse, response_model=None, include_in_schema=False)
async def complete_oauth_login(
    session: auth.Session,
    provider: oauth.OAuthProvider,
    *,
    callback: Annotated[OAuthCallback, Query()],
    oauth_state: Annotated[str | None, Cookie(alias=cookies.OAUTH_STATE_COOKIE)] = None,
) -> RedirectResponse:
    """Complete one verified provider sign-in and issue a LongLink browser session.

    Returns:
        A first-party redirect with an authentication cookie on success, or a generic sign-in failure redirect.

    """
    # Validate the provider callback before processing a provider-declared cancellation or failure.
    try:
        expected_state, verifier = token.oauth_state_claims(oauth_state or "", provider)
    except jwt.PyJWTError:
        return oauth_failure_response()
    if (
        callback.state is None
        or not hmac.compare_digest(expected_state, callback.state)
        or callback.error is not None
        or callback.code is None
    ):
        return oauth_failure_response()

    # Exchange the provider code only after the local callback proof has been verified.
    identity = await oauth.identity(provider, callback.code, verifier)
    if identity is None:
        return oauth_failure_response()

    # Resolve a stable provider identity before safely linking verified email ownership.
    user = await users.resolve_oauth_user(session, provider, identity)
    if user is None:
        return oauth_failure_response()

    # Recheck callback proof expiry after provider I/O before publishing browser authentication.
    response = RedirectResponse(f"{env.PUBLIC_URL}/", status_code=302)
    try:
        token.oauth_state_claims(oauth_state or "", provider)
        await set_auth_session(session, response, user)
    except (jwt.PyJWTError, IntegrityError):
        return oauth_failure_response()

    # Remove callback proof after the browser session is published.
    cookies.delete_browser_cookie(response, cookies.OAUTH_STATE_COOKIE)
    return response


# Deployment rate limiting bounds unauthenticated credential work before it reaches the API.
@router.post("/auth/password/login", status_code=204)
async def password_login(session: auth.Session, response: Response, payload: PasswordLogin) -> None:
    """Authenticate a local account and create one signed browser session.

    Raises:
        HTTPException: With status 400 if the email or password does not identify an active account.

    """
    # Load the canonical account identity before verifying its credential.
    user = await users.by_email(session, payload.email)
    if user is None:
        await passwords.hash_password(payload.password)
        raise HTTPException(status_code=400, detail="Invalid email or password.")

    # Verify the supplied password before issuing a session.
    password_matches = await passwords.verify_password(payload.password, user.password)
    if not password_matches or user.deleted_at is not None:
        raise HTTPException(status_code=400, detail="Invalid email or password.")

    # Issue the signed browser session for the verified account.
    await set_auth_session(session, response, user)


@router.post("/auth/logout", status_code=204, include_in_schema=False)
async def logout(request: Request, session: auth.Session, response: Response, origin: Annotated[str | None, Header()] = None) -> None:
    """Remove the active browser credential.

    Raises:
        HTTPException: With status 403 if the browser request lacks the trusted origin.

    """
    # Block cross-origin requests from clearing an authenticated browser session.
    if origin is not None and origin != env.PUBLIC_URL:
        raise HTTPException(status_code=403, detail="Origin required")

    account = request.headers.get("X-LongLink-Account")
    if account is not None:
        await auth.browseruser(session, request.cookies.get(cookies.AUTH_COOKIE), account)

    # Match the authentication-cookie scope so browsers reliably remove the credential.
    cookies.delete_browser_cookie(response, cookies.AUTH_COOKIE)


# Deployment rate limiting bounds unauthenticated email delivery requests before they reach the API.
@router.post("/auth/forgot-password", response_model=None, status_code=202)
async def request_password_reset(
    session: auth.Session,
    email: Annotated[Email, Body(embed=True)],
    background_tasks: BackgroundTasks,
) -> None:
    """Queue password reset delivery without disclosing account existence."""
    # Missing and inactive accounts receive the same response as eligible accounts.
    user = await users.by_email(session, email)
    if user is None or user.deleted_at is not None:
        return

    # Generate signed proof and perform SMTP delivery only after the response has been sent.
    credential = token.create_password_reset_token(user)
    background_tasks.add_task(mail.send_password_reset_email, user.email, credential)


@router.post("/auth/reset-password/verify", status_code=204)
async def verify_password_reset_token(session: auth.Session, response: Response, payload: TokenPayload) -> None:
    """Exchange an emailed reset bearer token for browser-only proof."""
    # Validate the bearer credential before moving it into a restricted cookie.
    await password_reset_user(session, payload.token)
    cookies.set_browser_cookie(response, cookies.RESET_COOKIE, payload.token, 900)


@router.get("/auth/reset-password/setup", status_code=204)
async def get_password_reset_setup(
    session: auth.Session,
    response: Response,
    password_reset_token: Annotated[str | None, Cookie(alias=cookies.RESET_COOKIE)] = None,
) -> None:
    """Restore password reset state from browser-only proof."""
    # Refreshes validate only the restricted cookie, never an exposed URL credential.
    await password_reset_user(session, password_reset_token or "")
    response.headers["Cache-Control"] = "no-store"


@router.post("/auth/reset-password", status_code=204)
async def reset_password(
    session: auth.Session,
    response: Response,
    payload: PasswordResetComplete,
    password_reset_token: Annotated[str | None, Cookie(alias=cookies.RESET_COOKIE)] = None,
) -> None:
    """Replace a password using browser-only reset proof.

    Raises:
        HTTPException: With status 400 if the validated reset credential is no longer current.

    """
    # Resolve the active account from one valid, current password-reset credential.
    user = await password_reset_user(session, password_reset_token or "")

    # Reject proof consumed by a competing reset before committing the replacement.
    if not await users.replace_password(session, user, payload.password):
        raise HTTPException(status_code=400, detail=INVALID_RESET_LINK)
    await session.commit()

    # Remove reset proof only after the replacement password commits.
    response.headers["Cache-Control"] = "no-store"
    cookies.delete_browser_cookie(response, cookies.RESET_COOKIE)


# Deployment rate limiting bounds unauthenticated email delivery requests before they reach the API.
@router.post("/auth/register", response_model=None, status_code=202)
async def request_registration(session: auth.Session, email: Annotated[Email, Body(embed=True)], background_tasks: BackgroundTasks) -> None:
    """Send a stateless registration link when the email has no account."""
    # Keep the response non-enumerating while avoiding registration mail for existing accounts.
    if await users.email_taken(session, email):
        return

    # Email proof contains no password or pending user identifier.
    credential = token.create_registration_token(email)
    background_tasks.add_task(mail.send_signup_verification_email, email, credential)


@router.post("/auth/verify", response_model=EmailPayload)
async def verify_registration_token(response: Response, payload: TokenPayload) -> dict[str, Email]:
    """Validate an emailed registration token without creating an account.

    Returns:
        The verified email under email.

    """
    # Convert invalid and expired tokens into one stable authentication error.
    email = registration_email(payload.token)
    cookies.set_browser_cookie(response, cookies.REGISTRATION_COOKIE, payload.token, token.EMAIL_TOKEN_LIFETIME_SECONDS)
    return {"email": email}


@router.get("/auth/register/setup", response_model=EmailPayload)
async def get_registration_setup(
    response: Response,
    registration_token: Annotated[str | None, Cookie(alias=cookies.REGISTRATION_COOKIE)] = None,
) -> dict[str, Email]:
    """Restore verified registration state from its browser-only cookie.

    Returns:
        The email authenticated by the registration setup cookie.

    """
    # Refreshes never need the emailed credential after its initial exchange.
    email = registration_email(registration_token or "")
    response.headers["Cache-Control"] = "no-store"
    return {"email": email}


@router.post("/auth/register/complete", response_model=UserSummary, status_code=201)
async def complete_registration(
    session: auth.Session,
    response: Response,
    payload: RegistrationComplete,
    registration_token: Annotated[str | None, Cookie(alias=cookies.REGISTRATION_COOKIE)] = None,
) -> User:
    """Create and authenticate an account after stateless email verification.

    Returns:
        The newly created user after setting the signed authentication cookie.

    Raises:
        HTTPException: With status 409 if an account with the verified email already exists.

    """
    # Bind account creation to the signed email rather than any client-supplied identity.
    email = registration_email(registration_token or "")

    # Commit account creation before publishing browser authentication.
    try:
        user = await users.register(session, payload.name, email, payload.password)
        await set_auth_session(session, response, user)
    except IntegrityError as exc:
        raise HTTPException(
            status_code=409,
            detail="An account with this email already exists. Sign in or reset your password to continue.",
        ) from exc

    # Remove email verification proof only after account creation commits.
    cookies.delete_browser_cookie(response, cookies.REGISTRATION_COOKIE)
    return user
