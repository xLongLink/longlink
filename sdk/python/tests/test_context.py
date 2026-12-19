import pytest
import secrets
from http import HTTPStatus
from uuid import UUID
from datetime import UTC, datetime, timedelta
from longlink import User, context, identity, permissions
from longlink.app import LongLink
from fastapi.testclient import TestClient

IDENTITY_SECRET = secrets.token_urlsafe(32)


def identity_headers(user: User, catalog: permissions.Catalog) -> dict[str, str]:
    """Build one current Platform identity assertion for context tests.

    Returns
    -------
    dict[str, str]
        Signed identity header carrying the supplied user and write-role grants.

    """
    # Use the shared token constructor used by the Platform gateway.
    return {"x-longlink-identity": identity.create_identity_token(user, IDENTITY_SECRET, catalog.access("write"))}


@pytest.mark.usefixtures("solution_source")
def test_data_resolves_request_services(monkeypatch: pytest.MonkeyPatch) -> None:
    """Persist newer signed profiles and ignore equal or older snapshots."""
    # Arrange
    user_id = UUID(int=2)
    monkeypatch.setenv("LONGLINK_ENV", "testing")
    monkeypatch.setenv("LONGLINK_IDENTITY_SECRET", IDENTITY_SECRET)
    app = LongLink()
    user = User(id=user_id, name="Original", email="user@example.com", updated_at=datetime.now(UTC))

    @app.get("/")
    def get_context(value: context.Context) -> dict[str, str | bool]:
        """Expose dependency values for the request-boundary test.

        Returns
        -------
        dict[str, str | bool]
            User name and whether request storage matches application storage.

        """
        return {"name": value.user.name if value.user is not None else "", "storage_matches": value.storage is app.state.longlink.storage}

    async def read_profile() -> tuple[str, str, str]:
        """Read committed profile fields outside the request's identity map.

        Returns
        -------
        tuple[str, str, str]
            Persisted user name, email, and avatar.

        """
        async with app.state.longlink.database.session() as session:
            persisted = await session.get(User, user_id)
            assert persisted is not None
            return persisted.name, persisted.email, persisted.avatar

    client = TestClient(app)

    # Act
    with client:
        response = client.get("/", headers=identity_headers(user, app.state.permission_catalog))
        updated = user.model_copy(
            update={
                "name": "Updated",
                "email": "updated@example.com",
                "avatar": "https://example.com/updated.png",
                "updated_at": user.updated_at + timedelta(seconds=1),
            },
        )
        refreshed = client.get("/", headers=identity_headers(updated, app.state.permission_catalog))
        conflicting = updated.model_copy(
            update={"name": "Conflicting", "email": "conflicting@example.com", "avatar": "https://example.com/conflicting.png"},
        )
        same_version = client.get("/", headers=identity_headers(conflicting, app.state.permission_catalog))
        stale = client.get("/", headers=identity_headers(user, app.state.permission_catalog))
        assert client.portal is not None
        persisted_profile = client.portal.call(read_profile)
        guest_token = identity.create_identity_token(None, IDENTITY_SECRET, app.state.permission_catalog.access("read"))
        guest_response = client.get("/", headers={"x-longlink-identity": guest_token})

    # Assert
    assert response.status_code == HTTPStatus.OK
    assert response.json() == {"name": "Original", "storage_matches": True}
    assert refreshed.status_code == HTTPStatus.OK
    assert refreshed.json() == {"name": "Updated", "storage_matches": True}
    assert same_version.status_code == HTTPStatus.OK
    assert same_version.json() == refreshed.json()
    assert stale.status_code == HTTPStatus.OK
    assert stale.json() == refreshed.json()
    assert persisted_profile == ("Updated", "updated@example.com", "https://example.com/updated.png")
    assert guest_response.status_code == HTTPStatus.OK
    assert guest_response.json() == {"name": "", "storage_matches": True}


@pytest.mark.usefixtures("solution_source")
def test_data_closes_database_session_when_endpoint_fails(monkeypatch: pytest.MonkeyPatch) -> None:
    """Roll back business changes without rolling back the signed user profile."""
    # Arrange
    monkeypatch.setenv("LONGLINK_ENV", "testing")
    monkeypatch.setenv("LONGLINK_IDENTITY_SECRET", IDENTITY_SECRET)
    app = LongLink()
    user = User(id=UUID(int=2), name="Persisted", email="user@example.com")

    @app.get("/")
    async def fail(value: context.Context) -> None:
        """Fail after the context dependency opens its session.

        Raises
        ------
        RuntimeError
            The request deliberately fails after database session initialization.

        """
        assert value.user is not None
        value.user.name = "Rolled back"
        await value.database.flush()
        msg = "endpoint failed"
        raise RuntimeError(msg)

    async def persisted_name() -> str:
        """Read the profile independently of the failed request session.

        Returns
        -------
        str
            User name persisted before the failing request.

        """
        async with app.state.longlink.database.session() as session:
            persisted = await session.get(User, user.id)
            assert persisted is not None
            return persisted.name

    # Act
    with TestClient(app) as client:
        with pytest.raises(RuntimeError, match="endpoint failed"):
            client.get("/", headers=identity_headers(user, app.state.permission_catalog))

        # Assert the independent profile transaction survived the failed business transaction.
        assert client.portal is not None
        assert client.portal.call(persisted_name) == "Persisted"
