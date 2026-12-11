import httpx2
import pytest
import secrets
from src.utils import oauth
from unittest.mock import AsyncMock


@pytest.fixture
def provider_responses(monkeypatch: pytest.MonkeyPatch) -> dict[str, object]:
    """Supply provider responses at the HTTP boundary.

    Returns:
        Mutable provider payloads used by the real OAuth code exchange.

    """
    monkeypatch.setattr(oauth.env, "GOOGLE_OAUTH_CLIENT_ID", "google-client")
    monkeypatch.setattr(oauth.env, "GOOGLE_OAUTH_CLIENT_SECRET", secrets.token_urlsafe(32))
    monkeypatch.setattr(oauth.env, "GITHUB_OAUTH_CLIENT_ID", "github-client")
    monkeypatch.setattr(oauth.env, "GITHUB_OAUTH_CLIENT_SECRET", secrets.token_urlsafe(32))
    responses: dict[str, object] = {
        str(oauth.GOOGLE_TOKEN_URL): {"access_token": "provider-token"},
        str(oauth.GITHUB_TOKEN_URL): {"access_token": "provider-token"},
    }

    def respond(request: httpx2.Request) -> httpx2.Response:
        """Return the configured provider payload.

        Returns:
            JSON for the requested provider endpoint.

        """
        return httpx2.Response(200, json=responses[str(request.url)], request=request)

    monkeypatch.setattr(
        httpx2.AsyncHTTPTransport,
        "handle_async_request",
        AsyncMock(side_effect=respond),
    )
    return responses


async def test_google_identity_accepts_verified_profile(provider_responses: dict[str, object]) -> None:
    """Return a verified identity for a complete Google userinfo response."""
    # Arrange
    provider_responses[oauth.GOOGLE_USERINFO_URL] = {
        "email_verified": True,
        "sub": "google-subject-1",
        "email": "user@example.com",
        "name": "Example User",
        "picture": "https://example.com/avatar.png",
    }

    # Act
    result = await oauth.identity("google", "provider-code", "pkce-verifier")

    # Assert
    assert result is not None
    assert result.subject == "google-subject-1"
    assert str(result.email) == "user@example.com"
    assert result.name == "Example User"
    assert result.avatar == "https://example.com/avatar.png"


@pytest.mark.parametrize(
    "payload",
    [
        {"sub": "google-subject-1", "email": "user@example.com", "email_verified": False},
        # An email claim without verified ownership cannot link an account.
        {"sub": "google-subject-1", "email": "user@example.com"},
        [],
        None,
        pytest.param({"email_verified": True, "sub": "google-subject-1", "email": "not-an-email"}, id="invalid-email"),
        pytest.param({"email_verified": True, "sub": "s" * 256, "email": "user@example.com"}, id="oversized-subject"),
    ],
)
async def test_google_identity_rejects_unverified_or_malformed_payload(payload: object, provider_responses: dict[str, object]) -> None:
    """Reject Google profiles with unverified or unusable identity fields."""
    # Arrange
    provider_responses[oauth.GOOGLE_USERINFO_URL] = payload

    # Act
    result = await oauth.identity("google", "provider-code", "pkce-verifier")

    # Assert
    assert result is None


async def test_google_identity_falls_back_to_email_local_part(provider_responses: dict[str, object]) -> None:
    """Derive a usable profile name when Google omits display names."""
    # Arrange
    provider_responses[oauth.GOOGLE_USERINFO_URL] = {"email_verified": True, "sub": "google-subject-1", "email": "fallback@example.com"}

    # Act
    result = await oauth.identity("google", "provider-code", "pkce-verifier")

    # Assert
    assert result is not None
    assert result.name == "fallback"


async def test_github_identity_selects_primary_verified_email(provider_responses: dict[str, object]) -> None:
    """Return the primary verified GitHub email among several candidates."""
    # Arrange
    provider_responses[oauth.GITHUB_USER_URL] = {"id": 123456, "login": "octocat"}
    provider_responses[oauth.GITHUB_EMAILS_URL] = [
        {"email": "secondary@example.com", "primary": False, "verified": True},
        {"email": "unverified@example.com", "primary": True, "verified": False},
        {"email": "primary@example.com", "primary": True, "verified": True},
    ]

    # Act
    result = await oauth.identity("github", "provider-code", "pkce-verifier")

    # Assert
    assert result is not None
    assert result.subject == "123456"
    assert str(result.email) == "primary@example.com"
    assert result.name == "octocat"


@pytest.mark.parametrize(
    ("raw_subject", "primary", "email"),
    [
        pytest.param(True, True, "primary@example.com", id="boolean-subject"),
        pytest.param("123456", True, "primary@example.com", id="string-subject"),
        pytest.param(None, True, "primary@example.com", id="missing-subject"),
        # GitHub requires one address that is both primary and verified.
        pytest.param(123456, False, "secondary@example.com", id="no-primary-verified-email"),
        pytest.param(123456, True, "not-an-email", id="invalid-primary-email"),
    ],
)
async def test_github_identity_rejects_malformed_profile(
    raw_subject: object,
    provider_responses: dict[str, object],
    *,
    primary: bool,
    email: str,
) -> None:
    """Reject GitHub identities without a valid subject and primary verified email."""
    # Arrange
    provider_responses[oauth.GITHUB_USER_URL] = {"id": raw_subject, "login": "octocat"}
    provider_responses[oauth.GITHUB_EMAILS_URL] = [{"email": email, "primary": primary, "verified": True}]

    # Act
    result = await oauth.identity("github", "provider-code", "pkce-verifier")

    # Assert
    assert result is None
