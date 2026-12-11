import jwt
import pytest
from uuid import UUID
from datetime import UTC, datetime, timedelta
from longlink import User, identity, permissions

IDENTITY_SECRET = "test-identity-secret-01234567890"


@pytest.mark.parametrize("role", ["read", "reviewer-1_local", "a" * 64])
def test_development_identity_preserves_valid_role_names(role: str) -> None:
    """Accept the permission grammar without transforming local role names."""
    # Arrange
    user = User(id=UUID(int=1), name="Test User", email="test@example.com")

    # Act
    profile = identity.DevelopmentIdentity(role=role, user=user)

    # Assert
    assert profile.role == role


def mint_identity_token(
    secret: str = IDENTITY_SECRET,
    claims: dict[str, object] | None = None,
    algorithm: str = identity.IDENTITY_TOKEN_ALGORITHM,
    omit: str | None = None,
) -> str:
    """Mint one execution-time identity token with controlled defects.

    Returns
    -------
    str
        Signed token with the scenario's overridden claims, secret, and algorithm.

    """
    # Start with a real current assertion and decode it only to construct controlled test defects.
    access = permissions.Access(catalog="a" * 64, endpoints=[0])
    token = identity.create_identity_token(User(id=UUID(int=1), name="Test User", email="test@example.com"), secret, access)
    payload = jwt.decode(token, options={"verify_signature": False})

    # Apply only the requested claim defects before signing with the requested algorithm.
    if claims is not None:
        payload.update(claims)

    if omit is not None:
        del payload[omit]

    return jwt.encode(payload, secret, algorithm=algorithm)


def test_identity_token_data_returns_identity_from_created_token() -> None:
    """Resolve the user bound to a current Platform identity assertion."""
    # Arrange
    user_id = UUID("00000000-0000-0000-0000-000000000001")
    user = User(id=user_id, name="Test User", email="test@example.com", avatar="https://example.com/avatar.png")
    access = permissions.Access(catalog="a" * 64, endpoints=[0])
    token = identity.create_identity_token(user, IDENTITY_SECRET, access)

    # Act
    result, result_access = identity.identity_token_data(token, IDENTITY_SECRET)

    # Assert
    assert result is not None
    assert result.model_dump() == user.model_dump()
    assert result_access == access
    claims = jwt.decode(token, IDENTITY_SECRET, algorithms=["HS256"], audience="longlink:identity")
    assert claims["sub"] == str(user_id)
    assert claims["aud"] == "longlink:identity"
    assert timedelta(seconds=claims["exp"] - claims["iat"]) == timedelta(minutes=5)

    # Anonymous assertions preserve grants without inventing a persisted user.
    guest_token = identity.create_identity_token(None, IDENTITY_SECRET, access)
    guest, guest_access = identity.identity_token_data(guest_token, IDENTITY_SECRET)
    assert guest is None
    assert guest_access == access


def test_identity_token_data_rejects_empty_identity_secret() -> None:
    """Reject identity verification when the Solution secret is absent."""
    # Act and assert
    with pytest.raises(jwt.InvalidTokenError, match="Identity secret is required"):
        identity.identity_token_data("token", "")


def test_identity_token_data_uses_subject_and_normalizes_profile_timestamp() -> None:
    """Keep the signed subject authoritative and profile timestamps comparable."""
    # Arrange
    token = mint_identity_token(
        claims={
            "profile": {
                "id": str(UUID(int=2)),
                "name": "Test User",
                "email": "test@example.com",
                "updated_at": "2026-10-18T03:00:00+03:00",
            },
        },
    )

    # Act
    user, _ = identity.identity_token_data(token, IDENTITY_SECRET)

    # Assert
    assert user is not None
    assert user.id == UUID(int=1)
    assert user.updated_at == datetime(2026, 10, 18, tzinfo=UTC)
    assert user.updated_at.tzinfo is UTC


INVALID_SIGNED_TOKENS = [
    pytest.param(IDENTITY_SECRET, {"access": None}, jwt.InvalidTokenError, id="null-access"),
    pytest.param(IDENTITY_SECRET, {"access": {"catalog": "invalid", "endpoints": []}}, jwt.InvalidTokenError, id="invalid-access"),
    pytest.param(IDENTITY_SECRET, {"exp": datetime(2000, 1, 1, tzinfo=UTC)}, jwt.ExpiredSignatureError, id="expired"),
    pytest.param(IDENTITY_SECRET, {"aud": "other-audience"}, jwt.InvalidAudienceError, id="wrong-audience"),
    pytest.param("other-identity-secret-01234567890", {}, jwt.InvalidSignatureError, id="wrong-secret"),
    pytest.param(IDENTITY_SECRET, {"profile": None}, jwt.InvalidTokenError, id="invalid-profile"),
    pytest.param(IDENTITY_SECRET, {"sub": "anonymous"}, jwt.InvalidTokenError, id="anonymous-with-profile"),
    pytest.param(
        IDENTITY_SECRET,
        {"profile": {"name": "User", "email": "user@example.com"}},
        jwt.InvalidTokenError,
        id="missing-profile-timestamp",
    ),
    # Signed profiles still require valid domain fields.
    pytest.param(
        IDENTITY_SECRET,
        {"profile": {"name": "User", "email": "invalid", "updated_at": "2026-10-18T00:00:00Z"}},
        jwt.InvalidTokenError,
        id="invalid-profile-email",
    ),
    pytest.param(
        IDENTITY_SECRET,
        {"profile": {"name": "User", "email": "user@example.com", "updated_at": "2026-10-18T00:00:00"}},
        jwt.InvalidTokenError,
        # Profile update ordering requires an explicit timezone.
        id="naive-profile-timestamp",
    ),
]


@pytest.mark.parametrize(("secret", "claims", "expected_error"), INVALID_SIGNED_TOKENS)
def test_identity_token_data_rejects_invalid_signed_token(
    secret: str,
    claims: dict[str, object],
    expected_error: type[jwt.InvalidTokenError],
) -> None:
    """Reject expired, wrongly scoped, and incorrectly signed identity assertions."""
    # Arrange
    encoded = mint_identity_token(secret, claims)

    # Act and assert
    with pytest.raises(expected_error):
        identity.identity_token_data(encoded, IDENTITY_SECRET)


def test_identity_token_data_rejects_unapproved_algorithm() -> None:
    """Reject an otherwise valid identity assertion signed with another algorithm."""
    # Arrange
    identity_secret = IDENTITY_SECRET * 2
    encoded = mint_identity_token(identity_secret, algorithm="HS384")

    # Act and assert
    with pytest.raises(jwt.InvalidTokenError):
        identity.identity_token_data(encoded, identity_secret)


def test_identity_token_data_rejects_malformed_subject() -> None:
    """Reject an otherwise valid identity token with a malformed UUID subject."""
    # Arrange
    token = mint_identity_token(claims={"sub": "not-a-uuid"})

    # Act and assert
    with pytest.raises(jwt.InvalidTokenError):
        identity.identity_token_data(token, IDENTITY_SECRET)


@pytest.mark.parametrize("missing_claim", ["sub", "aud", "iat", "exp", "profile", "access"])
def test_identity_token_data_rejects_missing_required_claim(missing_claim: str) -> None:
    """Reject an otherwise valid identity token missing any required claim."""
    # Arrange
    token = mint_identity_token(omit=missing_claim)

    # Act and assert
    with pytest.raises(jwt.InvalidTokenError):
        identity.identity_token_data(token, IDENTITY_SECRET)
