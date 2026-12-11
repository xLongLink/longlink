import jwt
import pytest
from uuid import UUID
from datetime import UTC, datetime, timedelta
from src.utils import token
from collections.abc import Mapping, Callable
from src.database.session import session_scope
from sqlalchemy.ext.asyncio import AsyncSession
from src.database.models.users import User


def signed_token(claims: Mapping[str, object]) -> str:
    """Sign controlled test claims with the configured session key and algorithm.

    Returns:
        The JWT encoding the supplied claims with the test session key.

    """
    return jwt.encode(dict(claims), token.env.SESSION_KEY, algorithm=token.JWT_ALGORITHM)


def expired_token(claims: dict[str, str]) -> str:
    """Encode expired test credentials without repeating the expiry construction.

    Returns:
        A signed JWT containing the supplied claims and an expired timestamp.

    """
    # Expire the credential one second before the validating clock reads it.
    return signed_token({**claims, "exp": datetime.now(UTC) - timedelta(seconds=1)})


WRONG_AUDIENCE_TOKEN_READERS = [
    pytest.param(token.create_auth_token, token.registration_claims, id="auth-as-registration"),
    pytest.param(token.create_password_reset_token, token.auth_token_claims, id="reset-as-auth"),
]


@pytest.mark.no_db
@pytest.mark.parametrize(("create_token", "read_claims"), WRONG_AUDIENCE_TOKEN_READERS)
def test_token_claims_reject_wrong_audience(
    create_token: Callable[[User], str],
    read_claims: Callable[[str], str | tuple[UUID, str]],
    password_hash: str,
) -> None:
    """Keep registration, browser session, and password-reset credentials separate."""
    # Arrange
    user = User(email="member@example.com", password=password_hash)
    encoded = create_token(user)

    # Act and assert
    with pytest.raises(jwt.InvalidAudienceError):
        read_claims(encoded)


@pytest.mark.no_db
async def test_password_reset_user_rejects_registration_token_audience() -> None:
    """Keep recovery credentials separate from registration proof."""
    # Arrange
    registration = token.create_registration_token("member@example.com")

    # Act and assert
    async with AsyncSession() as session:
        with pytest.raises(jwt.InvalidAudienceError):
            await token.password_reset_user(session, registration)


@pytest.mark.no_db
def test_auth_token_claims_reject_malformed_user_identity() -> None:
    """Reject browser credentials whose subject is not a UUID."""
    # Arrange
    invalid_token = signed_token({"sub": "not-a-uuid", "password_fingerprint": "fingerprint", "aud": token.AUTH_AUDIENCE})

    # Act and assert
    with pytest.raises(jwt.InvalidTokenError, match="Invalid browser session user"):
        token.auth_token_claims(invalid_token)


EXPIRED_TOKEN_CLAIMS = [
    pytest.param({"email": "member@example.com", "aud": token.REGISTRATION_AUDIENCE}, token.registration_claims, id="registration"),
    pytest.param(
        {"sub": "00000000-0000-0000-0000-000000000001", "password_fingerprint": "fingerprint", "aud": token.AUTH_AUDIENCE},
        # Browser authentication requires its own audience and password-bound identity.
        token.auth_token_claims,
        id="authentication",
    ),
]


@pytest.mark.no_db
@pytest.mark.parametrize(("claims", "function"), EXPIRED_TOKEN_CLAIMS)
def test_token_claims_reject_expired_token(claims: dict[str, str], function: Callable[[str], str | tuple[UUID, str]]) -> None:
    """Reject expired registration and browser credentials."""
    # Arrange
    encoded = expired_token(claims)

    # Act and assert
    with pytest.raises(jwt.ExpiredSignatureError):
        function(encoded)


@pytest.mark.no_db
def test_oauth_state_claims_rejects_cross_provider_token() -> None:
    """Reject OAuth browser credentials reused on another provider."""
    # Arrange
    credential = token.create_oauth_state_token("google", "expected-state", "pkce-verifier")

    # Act and assert
    with pytest.raises(jwt.InvalidTokenError, match="Invalid OAuth state token claims"):
        token.oauth_state_claims(credential, "github")


@pytest.mark.no_db
def test_oauth_state_claims_reject_expired_token() -> None:
    """Reject expired OAuth browser credentials before exchanging an authorization code."""
    # Arrange
    encoded = expired_token(
        {"provider": "google", "state": "expected-state", "verifier": "pkce-verifier", "aud": token.OAUTH_STATE_AUDIENCE},
    )

    # Act and assert
    with pytest.raises(jwt.ExpiredSignatureError):
        token.oauth_state_claims(encoded, "google")


@pytest.mark.no_db
@pytest.mark.parametrize(
    ("claims", "function", "message"),
    [
        pytest.param(
            {"aud": token.REGISTRATION_AUDIENCE},
            # Registration proof requires its email even when the signature is valid.
            token.registration_claims,
            "Invalid registration token claims",
            id="missing-registration-email",
        ),
        pytest.param(
            {"sub": "user", "aud": token.AUTH_AUDIENCE},
            token.auth_token_claims,
            "Invalid browser session claims",
            # Browser proof is unusable without its password-bound fingerprint.
            id="missing-auth-fingerprint",
        ),
    ],
)
def test_token_claims_reject_missing_required_fields(claims: dict[str, str], function: Callable[[str], object], message: str) -> None:
    """Reject signed credentials that omit their required identity claims."""
    # Arrange
    encoded = signed_token(claims)

    # Act and assert
    with pytest.raises(jwt.InvalidTokenError, match=message):
        function(encoded)


@pytest.mark.no_db
@pytest.mark.parametrize("email", ["", 123, ["member@example.com"], "not-an-email", None])
def test_registration_claims_reject_invalid_signed_email(email: object) -> None:
    """Translate invalid signed email claims into the authentication error contract."""
    # Arrange
    encoded = signed_token({"email": email, "aud": token.REGISTRATION_AUDIENCE})

    # Act and assert
    with pytest.raises(jwt.InvalidTokenError, match="Invalid registration token claims"):
        token.registration_claims(encoded)


@pytest.mark.no_db
def test_registration_claims_normalize_valid_signed_email() -> None:
    """Return the canonical identity rather than the unvalidated signed text."""
    # Arrange
    encoded = signed_token({"email": "  Member@EXAMPLE.COM  ", "aud": token.REGISTRATION_AUDIENCE})

    # Act
    email = token.registration_claims(encoded)

    # Assert
    assert email == "member@example.com"


INVALID_PASSWORD_RESET_CLAIMS = [
    pytest.param(
        {"sub": "not-a-uuid", "password_fingerprint": "fingerprint", "aud": token.RESET_AUDIENCE},
        signed_token,
        "Invalid password reset user",
        id="malformed-subject",
    ),
    # Reset proof cannot omit its password-bound fingerprint.
    pytest.param(
        {"sub": "00000000-0000-0000-0000-000000000001", "aud": token.RESET_AUDIENCE},
        signed_token,
        "Invalid password reset token claims",
        id="missing-fingerprint",
    ),
    pytest.param(
        {"sub": "00000000-0000-0000-0000-000000000001", "password_fingerprint": "fingerprint", "aud": token.RESET_AUDIENCE},
        # Expired proof is rejected even with a valid password fingerprint.
        expired_token,
        None,
        id="expired-token",
    ),
]


@pytest.mark.no_db
@pytest.mark.parametrize(("claims", "encode", "message"), INVALID_PASSWORD_RESET_CLAIMS)
async def test_password_reset_user_rejects_invalid_claims(
    claims: dict[str, str],
    encode: Callable[[dict[str, str]], str],
    message: str | None,
) -> None:
    """Reject invalid recovery credentials before loading an account."""
    # Arrange
    encoded = encode(claims)

    # Act and assert
    async with AsyncSession() as session:
        with pytest.raises(jwt.InvalidTokenError, match=message):
            await token.password_reset_user(session, encoded)


async def test_password_reset_user_rejects_missing_account(password_hash: str) -> None:
    """Reject password-reset credentials whose account is no longer active."""
    # Arrange
    user = User(email="missing@example.com", password=password_hash)
    encoded = token.create_password_reset_token(user)

    # Act and assert
    async with session_scope() as session:
        with pytest.raises(jwt.InvalidTokenError, match="Invalid password reset token"):
            await token.password_reset_user(session, encoded)


async def test_credential_user_rejects_deleted_account_with_matching_fingerprint(users: tuple[User, User, User]) -> None:
    """Reject deleted accounts even when their credential fingerprint still matches."""
    # Arrange
    _administrator, active_user, deleted_user = users
    async with session_scope() as session:
        deleted_row = await session.get(User, deleted_user.id)
        assert deleted_row is not None
        deleted_row.deleted_at = datetime.now(UTC)
        await session.commit()

    # Act
    async with session_scope() as session:
        active = await token.credential_user(session, active_user.id, token.password_fingerprint(active_user.password))
        deleted = await token.credential_user(session, deleted_user.id, token.password_fingerprint(deleted_user.password))

    # Assert
    assert active is not None
    assert active.id == active_user.id
    assert deleted is None
