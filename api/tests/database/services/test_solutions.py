import pytest
import asyncio
from http import HTTPStatus
from uuid import uuid4
from alembic import command
from fastapi import HTTPException
from sqlmodel import col
from factories import add_member, create_solution, create_organization
from src.utils import images
from sqlalchemy import delete, select, update
from src.database import session as database_session
from alembic.config import Config
from sqlalchemy.exc import IntegrityError
from tests.conftest import create_client
from src.environments import env
from src.models.roles import OrganizationRoles
from src.models.types import Image
from sqlalchemy.engine import URL
from src.models.metadata import LongLinkMetadata
from longlink.permissions import Catalog
from src.database.session import session_scope
from src.models.solutions import SolutionCreate
from src.database.services import solutions, organizations
from src.models.pagination import Pagination
from sqlalchemy.ext.asyncio import create_async_engine
from src.database.models.users import User
from src.database.models.solutions import Revision, Solution
from src.database.models.association import UserOrganization
from src.database.models.permissions import SolutionMemberAccess


@pytest.mark.parametrize("member_role", [OrganizationRoles.read, OrganizationRoles.maintain])
async def test_create_grants_write_access_only_to_organization_administrators(
    users: tuple[User, User, User],
    member_role: OrganizationRoles,
) -> None:
    """Grant local owners and administrators write access with the creator's audit identity."""
    # Arrange
    owner, administrator, member = users
    organization = await create_organization(owner)
    await add_member(user=administrator, organization=organization, role=OrganizationRoles.admin)
    await add_member(user=member, organization=organization, role=member_role)
    await create_organization(member)
    metadata = LongLinkMetadata(image=Image("ghcr.io/longlink/dashboard@sha256:test"), permissions=Catalog(endpoints=[]))
    payload = SolutionCreate(name="Dashboard", image=metadata.image)

    # Act
    async with session_scope() as session:
        solution = await solutions.create(session, organization.id, payload, metadata=metadata, user_id=administrator.id)
        await session.commit()

    # Assert
    async with session_scope() as session:
        result = await session.scalars(select(SolutionMemberAccess).where(col(SolutionMemberAccess.solution_id) == solution.id))
        grants = result.all()
    assert {(grant.user_id, grant.role, grant.organization_id, grant.created_id) for grant in grants} == {
        (owner.id, "write", organization.id, administrator.id),
        (administrator.id, "write", organization.id, administrator.id),
    }


async def test_create_rejects_tombstoned_organization(users: tuple[User, User, User]) -> None:
    """Prevent new solutions from restoring a deleted Organization."""
    # Arrange
    owner = users[0]
    organization = await create_organization(owner)
    async with session_scope() as session:
        await organizations.soft_delete(session, organization.id, owner)
        await session.commit()

    # Act and assert
    metadata = LongLinkMetadata(image=Image("ghcr.io/longlink/dashboard@sha256:test"), permissions=Catalog(endpoints=[]))
    payload = SolutionCreate(name="Dashboard", image=metadata.image)
    async with session_scope() as session:
        with pytest.raises(HTTPException, match="409: Organization is not available"):
            await solutions.create(
                session,
                organization.id,
                payload,
                metadata=metadata,
                # The authenticated owner supplies audit attribution.
                user_id=owner.id,
            )

    # Assert
    async with session_scope() as session:
        fetched, total = await solutions.fetch(session, Pagination())
    assert fetched == []
    assert total == 0


@pytest.mark.usefixtures("reset_db")
async def test_create_rejects_missing_organization() -> None:
    """Reject solution creation when the Organization does not exist."""
    # Act and assert
    metadata = LongLinkMetadata(image=Image("ghcr.io/longlink/dashboard@sha256:test"), permissions=Catalog(endpoints=[]))
    payload = SolutionCreate(name="Dashboard", image=metadata.image)
    async with session_scope() as session:
        with pytest.raises(HTTPException, match="404: Organization not found"):
            await solutions.create(
                session,
                uuid4(),
                payload,
                metadata=metadata,
                # An unrelated identity must not gain creation access.
                user_id=uuid4(),
            )


async def test_create_refreshes_cached_maintainer_access_before_authorizing(users: tuple[User, User, User]) -> None:
    """Reject a deployment after cached maintainer access is demoted while preserving owner access."""
    # Arrange a current owner and a maintainer whose request authorization could become stale.
    owner, maintainer = users[1], users[2]
    organization = await create_organization(owner)
    await add_member(user=maintainer, organization=organization, role=OrganizationRoles.maintain)

    # Cache the maintainer as the route dependency does before awaiting external image metadata.
    async with session_scope() as session:
        cached_membership = await organizations.require_membership(session, maintainer.id, organization.id)
        assert cached_membership is not None
        assert cached_membership.role == OrganizationRoles.maintain

        # Demote the maintainer in a concurrent transaction after the request cached its authorization state.
        async with session_scope() as concurrent_session:
            membership = await concurrent_session.get(UserOrganization, (maintainer.id, organization.id))
            assert membership is not None
            membership.role = OrganizationRoles.read
            await concurrent_session.commit()

        # Act and assert the demoted maintainer cannot create a Solution, while the owner still can.
        metadata = LongLinkMetadata(image=Image("ghcr.io/longlink/dashboard@sha256:test"), permissions=Catalog(endpoints=[]))
        payload = SolutionCreate(name="Blocked dashboard", image=metadata.image)
        with pytest.raises(HTTPException, match="403: Permission required"):
            await solutions.create(
                session,
                organization.id,
                payload,
                metadata=metadata,
                # Maintenance access cannot bypass Organization creation policy.
                user_id=maintainer.id,
            )

        # An authorized creator can proceed after the rejected command.
        payload = SolutionCreate(name="Owner dashboard", image=metadata.image)
        solution = await solutions.create(session, organization.id, payload, metadata=metadata, user_id=owner.id)
        await session.commit()

    assert solution.organization_id == organization.id


async def test_delete_rejects_read_member_without_mutating_solution(users: tuple[User, User, User]) -> None:
    """Reject read members from deleting a Solution."""
    # Arrange
    owner, caller = users[0], users[1]
    organization = await create_organization(owner)
    solution = await create_solution(organization)
    await add_member(user=caller, organization=organization, role=OrganizationRoles.read)

    # Act and assert
    async with session_scope() as session:
        with pytest.raises(HTTPException, match="403: Permission required"):
            await solutions.delete(session, solution.id, caller.id)

    # Assert the denied deletion left the Solution unchanged in a fresh session.
    async with session_scope() as session:
        persisted = await session.get(Solution, solution.id)
    assert persisted is not None
    assert persisted.deleted_at is None


@pytest.mark.integration
async def test_revision_ownership_constraints_and_cleanup(monkeypatch: pytest.MonkeyPatch, postgres_url: URL, password_hash: str) -> None:
    """Exercise revision ownership, concurrent updates, and cascade cleanup on PostgreSQL."""
    # Migrate the fixture's fresh database using the application's async URL contract.
    database_url = postgres_url.set(drivername="postgresql+asyncpg")
    monkeypatch.setattr(env, "DATABASE_URL", database_url.update_query_dict({"ssl": "disable"}).render_as_string(hide_password=False))
    config = Config("alembic.ini")
    await asyncio.to_thread(command.upgrade, config, "head")
    engine = create_async_engine(database_url)
    try:
        await database_session.dispose_engine()
        monkeypatch.setattr(database_session, "create_async_engine", lambda *_args, **_kwargs: engine)
        session_factory = database_session.get_session()

        # Exercise tenant constraints with persisted PostgreSQL users and Solutions.
        async with session_factory() as session:
            owner = User(name="Owner", email="owner@example.com", password=password_hash)
            session.add(owner)
            await session.commit()
        organization = await create_organization(owner)
        first = await create_solution(organization, envs={"KEEP": "postgres-secret"})
        second = await create_solution(organization, name="other")

        # Competing HTTP commands inspect outside PostgreSQL locks, then serialize their snapshots.
        barrier = asyncio.Barrier(2)

        async def metadata(_image: Image, _connection: object | None = None) -> LongLinkMetadata:
            """Release both registry inspections together to exercise real row locking.

            Returns:
                Metadata for the shared immutable updated image with an empty endpoint catalog.

            """
            await asyncio.wait_for(barrier.wait(), timeout=5)
            return LongLinkMetadata(image=Image("ghcr.io/longlink/dashboard@sha256:updated"), permissions=Catalog(endpoints=[]))

        monkeypatch.setattr(images, "required_metadata", metadata)
        async with create_client(owner) as client:
            url = f"/api/v1/solutions/{first.id}/update"
            responses = await asyncio.gather(client.post(url, json={}), client.post(url, json={}))

            # Competing updates must yield one winner and one revision conflict.
            assert sorted(response.status_code for response in responses) == [HTTPStatus.NO_CONTENT, HTTPStatus.CONFLICT]
            async with session_factory() as session:
                current = await session.get(Solution, first.id)
                assert current is not None
                revision = await session.get(Revision, current.desired_revision_id)
                assert revision is not None
                assert revision.envs == {"KEEP": "postgres-secret"}

        # The actual migrated schema independently enforces same-Solution pointers.
        for reference in ("desired_revision_id", "deployed_revision_id"):
            async with session_factory() as session:
                # Accept constraint violations raised by either the UPDATE or its commit.
                with pytest.raises(IntegrityError):
                    # Commit-time and statement-time constraint failures share this transaction boundary.
                    async with session.begin():
                        await session.execute(
                            update(Solution).where(col(Solution.id) == first.id).values({reference: second.desired_revision_id}),
                        )

        # PostgreSQL cascades parent deletion through only its owned snapshots.
        async with session_factory() as session:
            await session.execute(delete(Solution).where(col(Solution.id) == first.id))
            await session.commit()
            assert await session.get(Revision, first.desired_revision_id) is None
            assert await session.get(Revision, second.desired_revision_id) is not None
    finally:
        # Dispose database connections before the fixture removes the database.
        await database_session.dispose_engine()
