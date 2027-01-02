import pytest
from http import HTTPStatus
from httpx2 import AsyncClient
from datetime import UTC, datetime, timedelta
from sqlmodel import col, select
from factories import create_organization
from unittest.mock import AsyncMock
from src.models.roles import OrganizationRoles
from src.database.session import session_scope
from src.database.services import organizations
from src.database.models.users import User
from src.database.models.association import UserOrganization
from src.database.models.invitations import OrganizationInvitation


async def test_get_me_returns_authenticated_user_profile_and_separate_org_memberships(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """Return profile and organization memberships from separate endpoints."""
    # Arrange
    user = users[0]
    organization = await create_organization(user)
    client = clients[0]

    # Act
    profile_response = await client.get("/api/v1/me")
    organizations_response = await client.get("/api/v1/me/organizations")

    # Assert
    assert profile_response.status_code == HTTPStatus.OK
    assert profile_response.headers["cache-control"] == "no-store"
    assert profile_response.json() == {
        "id": str(user.id),
        "name": user.name,
        "email": user.email,
        "avatar": user.avatar,
        "administrator": user.administrator,
        # Profile responses include the default personal appearance settings.
        "theme": "system",
        "preferences": {},
    }

    assert organizations_response.status_code == HTTPStatus.OK
    assert organizations_response.headers["cache-control"] == "no-store"
    assert organizations_response.json() == [
        {"organization": {"id": str(organization.id), "name": "acme", "status": "creating"}, "role": "owner"},
    ]


async def test_get_my_organizations_excludes_soft_deleted_organizations(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """Hide soft-deleted Organizations from the authenticated user's organization switcher."""
    # Arrange
    user = users[0]
    active = await create_organization(user, name="active")
    deleted = await create_organization(user, name="deleted")
    async with session_scope() as session:
        await organizations.soft_delete(session, deleted.id, user)
        await session.commit()
    client = clients[0]

    # Act
    response = await client.get("/api/v1/me/organizations")

    # Assert
    assert response.status_code == HTTPStatus.OK
    assert [item["organization"]["id"] for item in response.json()] == [str(active.id)]


async def test_list_users_returns_administrator_page_and_total(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """Return a bounded administrator page with the full visible-user total."""
    # Act
    response = await clients[0].get("/api/v1/users?page=2&page_size=1")

    # Assert
    assert response.status_code == HTTPStatus.OK
    payload = response.json()
    assert len(payload["items"]) == 1
    assert payload["items"][0]["id"] == str(users[1].id)
    assert payload["total"] == len(users)
    assert set(payload["items"][0]) == {"id", "name", "email", "avatar", "administrator", "created_at"}
    assert users[0].password not in response.text


async def test_list_users_rejects_anonymous_requests(client: AsyncClient) -> None:
    """Require authentication before exposing user summaries."""
    # Act
    response = await client.get("/api/v1/users")

    # Assert
    assert response.status_code == HTTPStatus.UNAUTHORIZED
    assert response.json() == {"detail": "Not authenticated"}


async def test_list_users_rejects_authenticated_non_administrator(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """Deny regular authenticated users access to the populated administrator directory."""
    # Arrange
    assert not users[1].administrator

    # Act
    response = await clients[1].get("/api/v1/users")

    # Assert
    assert response.status_code == HTTPStatus.FORBIDDEN
    assert response.json() == {"detail": "Permission required"}


async def test_patch_me_rejects_account_switch(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """Keep both profiles unchanged when a tab submits edits after an account switch."""
    # Arrange
    headers = {"X-LongLink-Account": str(users[0].id)}

    # Act
    response = await clients[1].patch("/api/v1/me", headers=headers, json={"name": "Stale edit"})

    # Assert
    assert response.status_code == HTTPStatus.UNAUTHORIZED
    assert response.json() == {"detail": "Not authenticated"}
    async with session_scope() as session:
        for user in users[:2]:
            persisted = await session.get(User, user.id)
            assert persisted is not None
            assert persisted.name == user.name


async def test_patch_me_ignores_privileged_fields_while_persisting_name(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """Allow profile changes without accepting administrator, password, or email updates."""
    # Arrange
    user = users[1]
    assert not user.administrator
    original_password = user.password
    original_email = user.email
    expected_name = "Updated Regular User"

    # Act
    response = await clients[1].patch(
        "/api/v1/me",
        headers={"X-LongLink-Account": str(user.id)},
        json={"name": expected_name, "administrator": True, "password": "replacement-password", "email": "replacement@example.com"},
    )

    # Assert
    assert response.status_code == HTTPStatus.OK
    assert response.json() == {
        "id": str(user.id),
        "name": expected_name,
        "email": original_email,
        "avatar": user.avatar,
        "administrator": False,
        "theme": "system",
        "preferences": {},
    }
    async with session_scope() as session:
        persisted_user = await session.get(User, user.id)
        assert persisted_user is not None
        assert persisted_user.name == expected_name
        assert persisted_user.administrator is False
        assert persisted_user.password == original_password
        assert persisted_user.email == original_email


async def test_preferences_merge_reset_and_isolation(clients: tuple[AsyncClient, AsyncClient, AsyncClient]) -> None:
    """Persist only the caller's overrides and reset individual keys."""
    # Arrange
    client = clients[1]
    initial = {"editor.fontSize": 17, "editor.wordWrap": "on"}
    response = await client.patch("/api/v1/me", json={"preferences": initial})
    assert response.json()["preferences"] == initial

    # Act
    await client.patch("/api/v1/me", json={"preferences": {"editor.wordWrap": None, "editor.formatOnSave": False}})
    await client.patch("/api/v1/me", json={"theme": "dark"})
    invalid = await client.patch("/api/v1/me", json={"preferences": {"editor.fontSize": "large"}})
    unsupported = await client.patch("/api/v1/me", json={"preferences": {"terminal.integrated.env.linux": {"PATH": "/bin"}}})
    current = await client.get("/api/v1/me")
    other = await clients[0].get("/api/v1/me")

    # Assert
    assert invalid.status_code == HTTPStatus.UNPROCESSABLE_ENTITY
    assert unsupported.status_code == HTTPStatus.UNPROCESSABLE_ENTITY
    assert current.json()["preferences"] == {"editor.fontSize": 17, "editor.formatOnSave": False}
    assert other.json()["preferences"] == {}


async def test_patch_me_persists_without_organization_database_access(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Update and repeat a profile change without contacting Organization infrastructure."""
    # Arrange
    user = users[1]
    await create_organization(user)
    expected_name = "Updated User"

    unavailable = AsyncMock(side_effect=AssertionError("Profile updates must not access Organization databases"))
    monkeypatch.setattr("src.kubernetes.client.api", unavailable)

    # Act
    response = await clients[1].patch("/api/v1/me", json={"name": expected_name, "theme": "dark"})
    retried = await clients[1].patch("/api/v1/me", json={"name": expected_name})

    # Assert
    unavailable.assert_not_called()
    assert response.status_code == HTTPStatus.OK
    assert retried.status_code == HTTPStatus.OK
    assert retried.json() == {
        "id": str(user.id),
        "name": expected_name,
        "email": user.email,
        "avatar": user.avatar,
        "administrator": user.administrator,
        # Name changes leave the saved theme intact.
        "theme": "dark",
        "preferences": {},
    }
    async with session_scope() as session:
        persisted_user = await session.get(User, user.id)
        assert persisted_user is not None
        assert persisted_user.name == expected_name
        assert persisted_user.theme == "dark"


async def test_accept_my_invitation_adds_membership(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """List only the account's unexpired invitations and turn an accepted one into membership."""
    # Arrange
    owner, invitee, other_user = users
    organization = await create_organization(owner)
    expired_organization = await create_organization(owner, name="expired")
    invitation = OrganizationInvitation(organization_id=organization.id, email=invitee.email, role=OrganizationRoles.write)
    invitation_id = invitation.id
    async with session_scope() as session:
        session.add(invitation)

        # Persist active and expired invitations to verify response filtering.
        session.add(OrganizationInvitation(organization_id=organization.id, email=other_user.email, role=OrganizationRoles.read))
        session.add(
            OrganizationInvitation(
                # Expired invitations do not grant active Organization access.
                organization_id=expired_organization.id,
                email=invitee.email,
                role=OrganizationRoles.read,
                created_at=datetime.now(UTC) - timedelta(days=7, seconds=1),
            ),
        )
        await session.commit()
    organization_payload = {"id": str(organization.id), "name": "acme", "status": "creating"}

    # Act
    invitations_response = await clients[1].get("/api/v1/me/invitations")
    accept_response = await clients[1].post(f"/api/v1/me/invitations/{invitation_id}/accept")
    organizations_response = await clients[1].get("/api/v1/me/organizations")
    remaining_response = await clients[1].get("/api/v1/me/invitations")

    # Assert
    assert invitations_response.status_code == HTTPStatus.OK
    assert invitations_response.json() == [{"id": str(invitation_id), "organization": organization_payload, "role": "write"}]
    assert accept_response.status_code == HTTPStatus.NO_CONTENT
    assert organizations_response.json() == [{"organization": organization_payload, "role": "write"}]
    assert remaining_response.json() == []


async def test_decline_my_invitation_removes_it_from_the_organization(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """Delete a declined invitation from the inviter's list without creating membership."""
    # Arrange
    owner, invitee = users[0], users[1]
    organization = await create_organization(owner)
    invitation = OrganizationInvitation(organization_id=organization.id, email=invitee.email, role=OrganizationRoles.write)
    invitation_id = invitation.id
    async with session_scope() as session:
        session.add(invitation)
        await session.commit()

    # Act
    decline_response = await clients[1].delete(f"/api/v1/me/invitations/{invitation_id}")
    invitations_response = await clients[0].get(f"/api/v1/organizations/{organization.id}/invitations")
    organizations_response = await clients[1].get("/api/v1/me/organizations")

    # Assert
    assert decline_response.status_code == HTTPStatus.NO_CONTENT
    assert invitations_response.status_code == HTTPStatus.OK
    assert invitations_response.json() == []
    assert organizations_response.json() == []


async def test_my_invitation_actions_reject_other_accounts(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """Hide invitations addressed to another account from accept and decline."""
    # Arrange
    owner, invitee, other_user = users
    organization = await create_organization(owner)
    invitation = OrganizationInvitation(organization_id=organization.id, email=invitee.email, role=OrganizationRoles.write)
    invitation_id = invitation.id
    async with session_scope() as session:
        session.add(invitation)
        await session.commit()

    # Act
    accept_response = await clients[2].post(f"/api/v1/me/invitations/{invitation_id}/accept")
    decline_response = await clients[2].delete(f"/api/v1/me/invitations/{invitation_id}")
    async with session_scope() as session:
        remaining_invitation = await session.get(OrganizationInvitation, invitation_id)
        membership = await session.get(UserOrganization, (other_user.id, organization.id))

    # Assert
    assert accept_response.status_code == HTTPStatus.NOT_FOUND
    assert decline_response.status_code == HTTPStatus.NOT_FOUND
    assert remaining_invitation is not None
    assert membership is None


@pytest.mark.usefixtures("captured_mail")
async def test_accept_my_invitation_has_no_cardless_member_limit(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """Invite and admit a sixth member without requiring a payment method."""
    # Arrange
    owner, invitee = users[0], users[1]
    organization = await create_organization(owner)
    async with session_scope() as session:
        for index in range(4):
            member = User(name=f"Member {index}", email=f"member-{index}@example.com", password=owner.password)

            # Persist each member before returning paginated membership summaries.
            session.add(member)
            session.add(UserOrganization(user_id=member.id, organization_id=organization.id, role=OrganizationRoles.read))
        await session.commit()

    # Act
    invitation_response = await clients[0].post(
        f"/api/v1/organizations/{organization.id}/invitations",
        json={"email": invitee.email, "role": "write"},
    )
    assert invitation_response.status_code == HTTPStatus.NO_CONTENT
    async with session_scope() as session:
        invitation = await session.scalar(
            select(OrganizationInvitation).where(col(OrganizationInvitation.organization_id) == organization.id),
        )
        assert invitation is not None
        assert invitation.email == invitee.email
        assert invitation.role == OrganizationRoles.write
        invitation_id = invitation.id

    # Accept the grant persisted by the owner's invitation request.
    response = await clients[1].post(f"/api/v1/me/invitations/{invitation_id}/accept")
    async with session_scope() as session:
        remaining_invitation = await session.get(OrganizationInvitation, invitation_id)
        membership = await session.get(UserOrganization, (invitee.id, organization.id))

    # Assert
    assert response.status_code == HTTPStatus.NO_CONTENT
    assert remaining_invitation is None
    assert membership is not None
    assert membership.role == OrganizationRoles.write
