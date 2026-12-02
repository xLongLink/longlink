import pytest
import asyncio
import src.database.session
from uuid import uuid4
from alembic import command
from fastapi import HTTPException
from datetime import UTC, datetime
from factories import add_member, create_compute, fetch_operations, create_organization
from sqlalchemy import text, inspect
from alembic.config import Config
from sqlalchemy.exc import DBAPIError
from src.environments import env
from src.models.roles import OrganizationRoles
from src.models.types import Image
from sqlalchemy.engine import URL
from src.models.metadata import LongLinkMetadata
from src.models.statuses import Status
from longlink.permissions import Catalog
from src.database.session import session_scope
from src.database.services import solutions, invitations, organizations
from src.models.operations import OperationKind
from src.models.pagination import Pagination
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from src.models.organizations import OrganizationUsageUpdate, OrganizationInvitationCreate
from src.database.models.users import User
from src.database.models.solutions import Solution
from src.database.models.operations import Operation
from src.database.models.association import UserOrganization
from src.database.models.invitations import OrganizationInvitation
from src.database.models.organizations import Organization


@pytest.mark.integration
@pytest.mark.no_db
@pytest.mark.parametrize("backend", ["postgresql", "mysql"])
async def test_organization_lock_serializes_transactions_and_refreshes_tombstones(
    monkeypatch: pytest.MonkeyPatch, backend: str, request: pytest.FixtureRequest, password_hash: str
) -> None:
    """Keep real backend writers serialized without committing or loading database credentials."""

    # Arrange a migrated backend and independent application sessions.
    if backend == "postgresql":
        database_url: URL = request.getfixturevalue("postgres_url")
        database_url = database_url.set(drivername="postgresql+asyncpg")
        migration_url = database_url.update_query_dict({"ssl": "disable"})
    else:
        database_url = request.getfixturevalue("mysql_url")
        database_url = database_url.set(drivername="mysql+aiomysql")
        migration_url = database_url.update_query_dict({"ssl-mode": "DISABLED"})
    monkeypatch.setattr(env, "DATABASE_URL", migration_url.render_as_string(hide_password=False))
    config = Config("alembic.ini")
    await asyncio.to_thread(command.upgrade, config, "head")
    engine = create_async_engine(database_url)
    try:
        session_factory = async_sessionmaker(engine, expire_on_commit=False)
        monkeypatch.setattr(src.database.session, "Session", session_factory)
        async with session_factory() as session:
            owner = User(name="Owner", email="owner@example.com", password=password_hash)
            session.add(owner)
            await session.commit()
        organization = await create_organization(owner)
        async with session_factory() as first, session_factory() as second:
            cached = await second.get(Organization, organization.id)
            assert cached is not None
            await second.rollback()

            # Act: the caller retains the row lock until its transaction ends.
            locked = await organizations.lock_row(first, organization.id)
            assert locked is not None
            assert "database_password" in inspect(locked).unloaded
            locked.name = "uncommitted"
            await first.flush()
            if backend == "postgresql":
                await second.execute(text("SET LOCAL lock_timeout = '200ms'"))
            else:
                await second.execute(text("SET SESSION innodb_lock_wait_timeout = 1"))
            async with asyncio.timeout(10):
                with pytest.raises(DBAPIError, match="lock timeout|Lock wait timeout"):
                    await organizations.lock_row(second, organization.id)
            await second.rollback()
            await first.rollback()

            # Assert rollback belongs to the caller, and refreshed locks retain deletion tombstones.
            current = await organizations.lock_row(first, organization.id)
            assert current is not None
            assert current.name == organization.name
            current.deleted_at = datetime.now(UTC)
            await first.commit()
            refreshed = await organizations.lock_row(second, organization.id)
            assert refreshed is cached
            assert refreshed.deleted_at is not None
            assert "database_password" in inspect(refreshed).unloaded
    finally:
        await engine.dispose()


async def test_usage_edit_rejects_unleased_allocation_after_nonallocation_work(users: tuple[User, User, User]) -> None:
    """Block capacity edits when another unfinished creation carries an allocation."""

    # Arrange
    organization = await create_organization(users[0])
    async with session_scope() as session:
        persisted = await session.get(Organization, organization.id)
        assert persisted is not None
        persisted.status = Status.running
        payload = OrganizationUsageUpdate.model_validate(persisted, from_attributes=True)
        first = Operation(kind=OperationKind.organization_create, target_id=organization.id)
        second = Operation(kind=OperationKind.organization_create, target_id=organization.id, allocation=payload.model_dump())
        session.add_all([first, second])
        await session.commit()

    # Act
    async with session_scope() as session:
        with pytest.raises(HTTPException, match="409: Organization capacity reconciliation is pending"):
            await organizations.update_usage(session, organization.id, users[0].id, payload)

    # Assert
    async with session_scope() as session:
        persisted = await session.get(Organization, organization.id)
        assert persisted is not None
        assert persisted.status == Status.running
        assert len(await fetch_operations()) == 2


async def test_fetch_ignores_deleted_organizations(users: tuple[User, User, User]) -> None:
    """Return only active organizations from the collection service."""

    # Arrange
    owner = users[0]
    active_organization = await create_organization(owner)
    deleted_organization = await create_organization(owner, name="deleted")
    async with session_scope() as session:
        await organizations.soft_delete(session, deleted_organization.id, owner)
        await session.commit()

        # Act
        fetched, total = await organizations.fetch(session, Pagination())

    # Assert
    assert [organization.id for organization in fetched] == [active_organization.id]
    assert total == 1


async def test_update_member_role_rejects_owner_changes_from_non_owners(users: tuple[User, User, User]) -> None:
    """Require owner access to change an owner's Organization role."""

    # Arrange
    owner, administrator = users[0], users[1]
    organization = await create_organization(owner)
    await add_member(user=administrator, organization=organization, role=OrganizationRoles.admin)

    # Act and assert
    async with session_scope() as session:
        with pytest.raises(HTTPException, match="403: Owner management permissions required"):
            await organizations.update_member_role(session, organization.id, owner.id, OrganizationRoles.read, administrator.id)


async def test_membership_mutation_services_revalidate_demoted_administrator_access(users: tuple[User, User, User]) -> None:
    """Reject stale administrator requests while retaining the owner's current invitation access."""

    # Arrange an owner and a current administrator with access to every remaining membership mutation.
    owner, administrator = users[1], users[2]
    organization = await create_organization(owner)
    await add_member(user=administrator, organization=organization, role=OrganizationRoles.admin)

    # Preserve legitimate owner invitation access before revoking the administrator.
    async with session_scope() as session:
        await invitations.create(
            session, organization.id, OrganizationInvitationCreate(email="owner-invited@example.com", role=OrganizationRoles.read), owner.id
        )
        await session.commit()

    async with session_scope() as session:
        invitation_id = (await invitations.fetch(session, organization.id))[0].id

    # Cache authorization in independent request sessions before concurrently demoting the administrator.
    async with session_scope() as create_invitation_session, session_scope() as revoke_invitation_session, session_scope() as role_session:
        for request_session in (create_invitation_session, revoke_invitation_session, role_session):
            cached_membership = await organizations.require_membership(request_session, administrator.id, organization.id)
            assert cached_membership is not None

        async with session_scope() as concurrent_session:
            # Revoke privileges through another transaction before the command resumes.
            membership = await concurrent_session.get(UserOrganization, (administrator.id, organization.id))
            assert membership is not None
            membership.role = OrganizationRoles.read
            await concurrent_session.commit()

        # Act and assert every service refreshes the persisted membership under its Organization lock.
        with pytest.raises(HTTPException, match="403: Permission required"):
            await invitations.create(
                create_invitation_session,
                organization.id,
                OrganizationInvitationCreate(email="blocked-invited@example.com", role=OrganizationRoles.read),
                administrator.id,
            )

        # Release the rejected command's write reservation before the next request.
        await create_invitation_session.rollback()

        # Cached membership must not authorize a command after demotion.
        with pytest.raises(HTTPException, match="403: Permission required"):
            await invitations.revoke(revoke_invitation_session, organization.id, invitation_id, administrator.id)
        await revoke_invitation_session.rollback()
        with pytest.raises(HTTPException, match="403: Permission required"):
            await organizations.update_member_role(role_session, organization.id, owner.id, OrganizationRoles.admin, administrator.id)

    # Verify none of the rejected mutations persisted in an independent session.
    async with session_scope() as session:
        remaining_invitations = await invitations.fetch(session, organization.id)
        owner_membership = await session.get(UserOrganization, (owner.id, organization.id))
        administrator_membership = await session.get(UserOrganization, (administrator.id, organization.id))

    assert [invitation.id for invitation in remaining_invitations] == [invitation_id]
    assert owner_membership is not None
    assert owner_membership.role == OrganizationRoles.owner
    assert administrator_membership is not None
    assert administrator_membership.role == OrganizationRoles.read


async def test_soft_delete_revalidates_demoted_owner_access(users: tuple[User, User, User]) -> None:
    """Reject an organization deletion after the initiating owner has been demoted."""

    # Arrange another owner so the initiating owner can be demoted through the supported role workflow.
    owner, second_owner = users[1], users[2]
    organization = await create_organization(owner)
    await add_member(user=second_owner, organization=organization, role=OrganizationRoles.owner)
    async with session_scope() as session:
        await organizations.update_member_role(session, organization.id, owner.id, OrganizationRoles.read, second_owner.id)
        await session.commit()

    # Act and assert the demoted owner cannot tombstone the Organization.
    async with session_scope() as session:
        with pytest.raises(HTTPException, match="403: Permission required"):
            await organizations.soft_delete(session, organization.id, owner)

    async with session_scope() as session:
        persisted = await session.get(Organization, organization.id)
    assert persisted is not None

    # Rejected deletion must leave the Organization active.
    assert persisted.deleted_at is None


async def test_create_selects_least_assigned_infrastructure(users: tuple[User, User, User]) -> None:
    """Assign the least-used Compute registry."""

    # Arrange
    owner = users[0]
    assigned_compute = await create_compute()
    available_compute = await create_compute()
    await create_organization(owner, compute=assigned_compute)

    # Act
    async with session_scope() as session:
        organization = await organizations.create(session, "balanced", owner)
        await session.commit()

    # Assert
    assert organization.compute_id == available_compute.id


async def test_create_accepts_duplicate_organization_name(users: tuple[User, User, User]) -> None:
    """Keep same-named Organizations distinct with their own owners and lifecycle work."""

    # Arrange
    organization = await create_organization(users[0])
    previous_operations = await fetch_operations()

    # Act
    async with session_scope() as session:
        duplicate = await organizations.create(session, "acme", users[1])
        await session.commit()

    # Each UUID retains a separate owner despite the identical display names.
    async with session_scope() as session:
        fetched, total = await organizations.fetch(session, Pagination())
        memberships = await organizations.members(session, organization.id)
        duplicate_memberships = await organizations.members(session, duplicate.id)
    assert {item.id for item in fetched} == {organization.id, duplicate.id}
    assert total == 2
    assert duplicate.id != organization.id
    assert duplicate.name == organization.name
    assert [(membership.user_id, membership.role) for membership in memberships] == [(users[0].id, OrganizationRoles.owner)]
    assert [(membership.user_id, membership.role) for membership in duplicate_memberships] == [(users[1].id, OrganizationRoles.owner)]
    operations = await fetch_operations()
    new_operations = [operation for operation in operations if operation.id not in {previous.id for previous in previous_operations}]
    assert len(new_operations) == 1
    assert new_operations[0].target_id == duplicate.id


async def test_soft_delete_tombstones_solutions_and_retains_memberships(users: tuple[User, User, User]) -> None:
    """Tombstone solutions while retaining Organization memberships until purge."""

    # Arrange
    owner, member = users[0], users[1]
    organization = await create_organization(owner)
    metadata = LongLinkMetadata(image=Image("ghcr.io/longlink/dashboard@sha256:test"), permissions=Catalog(endpoints=[]))
    async with session_scope() as session:
        solution = await solutions.create(
            session,
            organization.id,
            metadata,
            name="Dashboard",
            description=None,
            envs={},
            # Attribute the child Solution to the Organization owner.
            user_id=owner.id,
        )
        session.add(OrganizationInvitation(organization_id=organization.id, email="invited@example.com", role=OrganizationRoles.write))
        session.add(UserOrganization(user_id=member.id, organization_id=organization.id, role=OrganizationRoles.write))
        await session.commit()

    # Act
    async with session_scope() as session:
        result = await organizations.soft_delete(session, organization.id, owner)
        await session.commit()
        deleted_organization = await session.get(Organization, organization.id)
        deleted_solution = await session.get(Solution, solution.id)
        second_delete = await organizations.soft_delete(session, organization.id, owner)

        # A genuinely missing Organization remains distinguishable from a repeated deletion.
        with pytest.raises(HTTPException) as missing_delete:
            await organizations.soft_delete(session, uuid4(), owner)
        await session.commit()

    # Assert
    assert result is not None
    assert deleted_organization is not None
    async with session_scope() as session:
        members = await organizations.members(session, organization.id)
        assert await invitations.fetch(session, organization.id) == []
        assert await organizations.solutions(session, organization.id) == []
        assert all(operation.target_id != solution.id for operation in await fetch_operations())
    assert {member.user_id for member in members} == {owner.id, member.id}
    assert deleted_solution is not None

    # Parent deletion also tombstones the owned Solution exactly once.
    assert deleted_solution.deleted_at is not None
    assert (deleted_solution.deleted_id, deleted_solution.updated_id) == (owner.id, owner.id)
    assert second_delete is not None
    assert second_delete.id == result.id
    assert missing_delete.value.status_code == 404
    assert missing_delete.value.detail == "Organization not found"
