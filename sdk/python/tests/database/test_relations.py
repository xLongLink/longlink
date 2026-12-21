import pytest
from uuid import UUID
from typing import ClassVar
from longlink import User, Audit
from sqlmodel import Field, SQLModel, Relationship
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import registry
from collections.abc import AsyncIterator
from longlink.database import base as database_base
from longlink.database import audit
from longlink.utils.settings import Envs


@pytest.fixture
async def user_roles_database() -> AsyncIterator[tuple[registry, database_base.Database]]:
    """Own the temporary model's registry, table metadata, and database resources.

    Yields
    ------
    tuple[registry, database_base.Database]
        Isolated registry and database for the temporary role model.

    """
    # Own cleanup before any declaration or constructor can configure a failing mapper.
    mapper_registry = registry(metadata=SQLModel.metadata, class_registry={"User": User})
    database = database_base.Database(Envs(ENV="testing"))
    try:
        yield mapper_registry, database
    finally:
        # Release each local resource even if another cleanup step fails.
        try:
            await database.dispose()
        finally:
            try:
                # Release this test's mapper registry before removing table metadata.
                mapper_registry.dispose()
            finally:
                # Remove only the test table, including a partially configured declaration.
                table = SQLModel.metadata.tables.get("test_user_role_items")
                if table is not None:
                    SQLModel.metadata.remove(table)


async def test_user_relationships_persist_required_and_optional_roles(
    user_roles_database: tuple[registry, database_base.Database],
) -> None:
    """Persist independent user roles alongside audit identities and require an owner."""
    # Arrange
    mapper_registry, database = user_roles_database

    class RelationshipModel(Audit, registry=mapper_registry):
        """Own only this test's temporary mapper while sharing real table metadata."""

    class UserRoleItem(RelationshipModel, table=True):
        """Persist an owner and a distinct optional approver."""

        # Table metadata
        __tablename__: ClassVar[str] = "test_user_role_items"

        # Identifier
        id: int | None = Field(default=None, primary_key=True)

        # User identifiers
        owner_id: UUID = Field(foreign_key="users.id")
        approved_by_id: UUID | None = Field(default=None, foreign_key="users.id")

        # User relationships
        owner: User = Relationship(sa_relationship_kwargs={"foreign_keys": "[UserRoleItem.owner_id]", "lazy": "selectin"})
        approved_by: User | None = Relationship(
            sa_relationship_kwargs={"foreign_keys": "[UserRoleItem.approved_by_id]", "lazy": "selectin"},
        )

    owner = User(id=UUID("00000000-0000-0000-0000-000000000002"), name="Owner", email="owner@example.com")
    approver = User(id=UUID("00000000-0000-0000-0000-000000000003"), name="Approver", email="approver@example.com")

    # Act
    async with database.session() as session:
        session.add_all([owner, approver])
        unapproved = UserRoleItem(owner_id=owner.id, owner=owner)
        approved = UserRoleItem(owner_id=owner.id, owner=owner, approved_by=approver)
        session.add_all([unapproved, approved])
        with audit.actor(database_base.LOCAL_USER_ID):
            await session.commit()
        unapproved_id = unapproved.id
        approved_id = approved.id

    # Assert committed values through a fresh identity map.
    async with database.session() as session:
        unapproved = await session.get(UserRoleItem, unapproved_id)
        assert unapproved is not None
        assert unapproved.owner_id == owner.id
        assert unapproved.owner.id == owner.id
        assert unapproved.approved_by_id is None
        assert unapproved.approved_by is None

        # Inspect a second row with an explicitly assigned optional approver.
        approved = await session.get(UserRoleItem, approved_id)
        assert approved is not None

        # Explicit roles must not overwrite the audit identities.
        assert approved.owner_id == owner.id
        assert approved.owner.id == owner.id
        assert approved.approved_by_id == approver.id
        assert approved.approved_by is not None
        assert approved.approved_by.id == approver.id
        assert approved.created_id == database_base.LOCAL_USER_ID
        assert approved.updated_id == database_base.LOCAL_USER_ID
        assert approved.created_by.id == database_base.LOCAL_USER_ID
        assert approved.updated_by.id == database_base.LOCAL_USER_ID

    # Verify required relations through actual persistence.
    async with database.session() as session:
        session.add(UserRoleItem())  # ty: ignore[missing-argument]

        # Required user relations remain enforced by the database.
        with (
            pytest.raises(IntegrityError, match=r"NOT NULL constraint failed: test_user_role_items\.owner_id"),
            audit.actor(database_base.LOCAL_USER_ID),
        ):
            await session.commit()
        await session.rollback()
