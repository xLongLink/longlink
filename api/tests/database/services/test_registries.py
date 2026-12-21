import pytest
from http import HTTPStatus
from fastapi import HTTPException
from factories import create_organization
from sqlalchemy import text
from src.models.types import Image
from src.database.session import session_scope
from src.database.services import registries
from src.database.models.users import User
from src.database.models.registries import RegistryConnection


async def test_resolve_rejects_existing_connection_from_another_organization(users: tuple[User, User, User]) -> None:
    """Resolve retained credentials only for their owning Organization."""
    # Arrange
    organization = await create_organization(users[0])
    foreign_organization = await create_organization(users[2], name="foreign")
    connection = RegistryConnection(organization_id=organization.id, username="owner", credential="owner-token")
    async with session_scope() as session:
        session.add(connection)
        await session.commit()
    image = Image("ghcr.io/acme/private:latest")

    # Act
    async with session_scope() as session:
        resolved = await registries.resolve(session, organization.id, connection.id, image)
        assert resolved is not None
        assert resolved.id == connection.id
        assert resolved.organization_id == organization.id
        assert resolved.credential == "owner-token"
        with pytest.raises(HTTPException) as error:
            await registries.resolve(session, foreign_organization.id, connection.id, image)

    # Assert
    assert error.value.status_code == HTTPStatus.NOT_FOUND
    assert error.value.detail == "Registry connection not found"


async def test_resolve_does_not_decrypt_foreign_credentials(users: tuple[User, User, User]) -> None:
    """Reject foreign connections without interpreting their encrypted credentials."""
    # Arrange
    organization = await create_organization(users[0])
    foreign_organization = await create_organization(users[2], name="foreign")
    connection = RegistryConnection(organization_id=organization.id, username="owner", credential="owner-token")
    async with session_scope() as session:
        session.add(connection)
        await session.flush()
        await session.execute(
            text("UPDATE registry_connections SET credential = :value WHERE id = :id"),
            {"value": "invalid-ciphertext", "id": connection.id.hex},
        )
        await session.commit()
    image = Image("ghcr.io/acme/private:latest")

    # Act
    async with session_scope() as session:
        with pytest.raises(HTTPException) as error:
            await registries.resolve(session, foreign_organization.id, connection.id, image)

    # Assert
    assert error.value.status_code == HTTPStatus.NOT_FOUND
