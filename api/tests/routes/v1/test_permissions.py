import pytest
import pytest_asyncio
from http import HTTPStatus
from uuid import uuid4
from httpx2 import AsyncClient
from fastapi import HTTPException
from datetime import UTC, datetime
from pydantic import ValidationError
from factories import add_member, create_solution, create_organization
from tests.conftest import create_client
from src.models.roles import OrganizationRoles
from src.database.session import session_scope
from src.database.services import permissions, organizations
from src.models.permissions import Catalog
from src.database.models.users import User
from src.database.models.solutions import Revision, Solution
from src.database.models.association import UserOrganization
from src.database.models.permissions import PermissionCatalog, SolutionMemberAccess
from src.database.models.organizations import Organization


@pytest_asyncio.fixture
async def permission_solution(users: tuple[User, User, User]) -> tuple[Solution, User, User]:
    """Persist a deployed catalog, regular administrators, and independent tenant members.

    Returns:
        The deployed Solution, local member, and foreign Organization owner.

    """
    # Arrange ordinary identities without Platform administrator privileges.
    administrator = users[1]
    maintainer = users[2]
    member = User(name="Solution Member", email="solution-member@example.com", password=administrator.password)
    foreign_owner = User(name="Foreign Owner", email="foreign-owner@example.com", password=administrator.password)
    async with session_scope() as session:
        session.add_all([member, foreign_owner])
        await session.commit()

    # Keep the administrator below owner and the maintainer below administrator.
    organization = await create_organization(administrator)
    async with session_scope() as session:
        membership = await session.get(UserOrganization, (administrator.id, organization.id))
        assert membership is not None
        membership.role = OrganizationRoles.admin
        await session.commit()
    await add_member(user=maintainer, organization=organization, role=OrganizationRoles.maintain)
    await add_member(user=member, organization=organization, role=OrganizationRoles.read)
    await create_organization(foreign_owner, name="unrelated-tenant")

    # Use actual revision creation and catalog persistence without deployment infrastructure.
    catalog = Catalog.model_validate({"endpoints": [{"path": "/api/approve", "method": "POST", "roles": ["approver"]}]})
    solution = await create_solution(organization, catalog=catalog)
    return solution, member, foreign_owner


@pytest.mark.parametrize(("actor", "detail"), [("maintainer", "Permission required"), ("foreign-owner", "Access required")])
async def test_permission_management_requires_administration_in_the_solution_organization(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    permission_solution: tuple[Solution, User, User],
    actor: str,
    detail: str,
) -> None:
    """Reject unauthorized inspection and otherwise-valid writes without changing saved access."""
    # Arrange
    solution, member, foreign_owner = permission_solution
    revision_id = str(solution.deployed_revision_id)
    settings_url = f"/api/v1/solutions/{solution.id}/permissions"
    access_url = f"/api/v1/solutions/{solution.id}/members/{member.id}/access"
    async with session_scope() as session:
        assignment = SolutionMemberAccess(user_id=member.id, solution_id=solution.id, organization_id=solution.organization_id, role="read")
        session.add(assignment)
        await session.commit()

    # Establish that the same existing resource and member are readable by a regular Organization administrator.
    settings = await clients[1].get(settings_url)
    access = await clients[1].get(access_url)
    assert settings.status_code == HTTPStatus.OK
    assert settings.json() == {"roles": ["approver", "read", "write"], "revision_id": revision_id}
    assert access.status_code == HTTPStatus.OK
    assert access.json() == {"role": "read", "revision_id": revision_id}

    # Act
    caller = users[2] if actor == "maintainer" else foreign_owner
    async with create_client(caller) as client:
        denied_settings = await client.get(settings_url)
        denied_access = await client.get(access_url)
        denied_update = await client.put(access_url, json={"role": "approver", "revision_id": revision_id})

    # Assert
    assert denied_settings.status_code == HTTPStatus.FORBIDDEN
    assert denied_settings.json() == {"detail": detail}
    assert denied_access.status_code == HTTPStatus.FORBIDDEN
    assert denied_access.json() == {"detail": detail}
    assert denied_update.status_code == HTTPStatus.FORBIDDEN
    assert denied_update.json() == {"detail": detail}
    async with session_scope() as session:
        saved_access = await session.get(SolutionMemberAccess, (member.id, solution.id))
        assert saved_access is not None
        assert saved_access.role == "read"


@pytest.mark.parametrize("membership", ["foreign", "removed"])
async def test_administrator_cannot_manage_access_without_target_membership(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    permission_solution: tuple[Solution, User, User],
    membership: str,
) -> None:
    """Reject foreign and removed members before checking catalog revisions or saving access."""
    # Arrange
    solution, member, foreign_owner = permission_solution
    revision_id = str(solution.deployed_revision_id)
    target = foreign_owner if membership == "foreign" else member
    access_url = f"/api/v1/solutions/{solution.id}/members/{target.id}/access"
    client = clients[1]
    local_access = await client.get(f"/api/v1/solutions/{solution.id}/members/{member.id}/access")
    assert local_access.status_code == HTTPStatus.OK
    assert local_access.json() == {"role": None, "revision_id": revision_id}
    async with session_scope() as session:
        if membership == "removed":
            access = await session.get(UserOrganization, (member.id, solution.organization_id))
            assert access is not None
            await session.delete(access)
            await session.commit()
        assignment = await session.get(SolutionMemberAccess, (target.id, solution.id))
        assert assignment is None

    # Act
    access = await client.get(access_url)
    update = await client.put(access_url, json={"role": "approver", "revision_id": str(uuid4())})

    # Assert
    for response in (access, update):
        assert response.status_code == HTTPStatus.FORBIDDEN
        assert response.json() == {"detail": "Access required"}
    async with session_scope() as session:
        assignment = await session.get(SolutionMemberAccess, (target.id, solution.id))
        assert assignment is None


async def test_stale_revision_cannot_change_member_role_or_audit_history(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    permission_solution: tuple[Solution, User, User],
) -> None:
    """Reject an otherwise-valid role change reviewed against an outdated catalog."""
    # Arrange
    solution, member, _foreign_owner = permission_solution
    stale_revision_id = uuid4()
    assert stale_revision_id != solution.deployed_revision_id
    async with session_scope() as session:
        assignment = SolutionMemberAccess(
            role="read",
            user_id=member.id,
            created_id=users[2].id,
            updated_id=users[2].id,
            solution_id=solution.id,
            organization_id=solution.organization_id,
        )
        session.add(assignment)
        await session.commit()
        created_at = assignment.created_at
        updated_at = assignment.updated_at

    # Act
    response = await clients[1].put(
        f"/api/v1/solutions/{solution.id}/members/{member.id}/access",
        json={"role": "approver", "revision_id": str(stale_revision_id)},
    )

    # Assert
    assert response.status_code == HTTPStatus.CONFLICT
    assert response.json() == {"detail": "Permission catalog changed; reload before saving"}
    async with session_scope() as session:
        saved_access = await session.get(SolutionMemberAccess, (member.id, solution.id))
        assert saved_access is not None
        assert saved_access.role == "read"
        assert saved_access.created_id == users[2].id
        assert saved_access.updated_id == users[2].id
        assert saved_access.created_at == created_at
        assert saved_access.updated_at == updated_at


async def test_administrator_can_assign_declared_role_and_explicitly_disable_member_access(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    permission_solution: tuple[Solution, User, User],
) -> None:
    """Attribute changed assignments to their administrators and preserve audit history on unchanged saves."""
    # Arrange
    solution, member, _foreign_owner = permission_solution
    revision_id = str(solution.deployed_revision_id)
    access_url = f"/api/v1/solutions/{solution.id}/members/{member.id}/access"
    client = clients[1]
    async with session_scope() as session:
        membership = await session.get(UserOrganization, (users[2].id, solution.organization_id))
        assert membership is not None
        membership.role = OrganizationRoles.admin
        await session.commit()
        assert await session.get(SolutionMemberAccess, (member.id, solution.id)) is None

    # Act
    assigned = await client.put(access_url, json={"role": "approver", "revision_id": revision_id})
    access = await client.get(access_url)

    # Assert
    assert assigned.status_code == HTTPStatus.NO_CONTENT
    assert assigned.content == b""
    assert access.status_code == HTTPStatus.OK
    assert access.json() == {"role": "approver", "revision_id": revision_id}
    async with session_scope() as session:
        saved_access = await session.get(SolutionMemberAccess, (member.id, solution.id))
        assert saved_access is not None
        assert saved_access.role == "approver"
        assert saved_access.created_id == users[1].id
        assert saved_access.updated_id == users[1].id
        created_at = saved_access.created_at
        updated_at = saved_access.updated_at

    # Act
    unchanged = await clients[2].put(access_url, json={"role": "approver", "revision_id": revision_id})

    # Assert
    assert unchanged.status_code == HTTPStatus.NO_CONTENT
    async with session_scope() as session:
        unchanged_access = await session.get(SolutionMemberAccess, (member.id, solution.id))
        assert unchanged_access is not None
        assert unchanged_access.role == "approver"
        assert unchanged_access.created_id == users[1].id
        assert unchanged_access.updated_id == users[1].id
        assert unchanged_access.created_at == created_at
        assert unchanged_access.updated_at == updated_at

    # Act
    disabled = await clients[2].put(access_url, json={"role": None, "revision_id": revision_id})
    access = await client.get(access_url)

    # Assert
    assert disabled.status_code == HTTPStatus.NO_CONTENT
    assert disabled.content == b""
    assert access.status_code == HTTPStatus.OK
    assert access.json() == {"role": None, "revision_id": revision_id}
    async with session_scope() as session:
        saved_access = await session.get(SolutionMemberAccess, (member.id, solution.id))
        assert saved_access is not None
        assert saved_access.role is None
        assert saved_access.created_id == users[1].id
        assert saved_access.updated_id == users[2].id
        assert saved_access.created_at == created_at


async def test_unknown_role_preserves_member_access(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    permission_solution: tuple[Solution, User, User],
) -> None:
    """Reject undeclared roles without replacing an existing assignment."""
    # Arrange
    solution, member, _foreign_owner = permission_solution
    async with session_scope() as session:
        session.add(
            SolutionMemberAccess(user_id=member.id, solution_id=solution.id, organization_id=solution.organization_id, role="approver"),
        )
        await session.commit()

    # Act
    rejected = await clients[1].put(
        f"/api/v1/solutions/{solution.id}/members/{member.id}/access",
        json={"role": "unknown", "revision_id": str(solution.deployed_revision_id)},
    )

    # Assert
    assert rejected.status_code == HTTPStatus.UNPROCESSABLE_ENTITY
    assert rejected.json() == {"detail": "Unknown Solution role"}
    async with session_scope() as session:
        unchanged_access = await session.get(SolutionMemberAccess, (member.id, solution.id))
        assert unchanged_access is not None
        assert unchanged_access.role == "approver"


async def test_unassigned_member_does_not_inherit_other_user_or_solution_access(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    permission_solution: tuple[Solution, User, User],
) -> None:
    """Keep absent assignments null even when both join dimensions have unrelated grants."""
    # Arrange
    solution, member, _foreign_owner = permission_solution
    async with session_scope() as session:
        organization = await session.get(Organization, solution.organization_id)
        assert organization is not None
    other_solution = await create_solution(organization, name="other")
    async with session_scope() as session:
        session.add_all(
            [
                SolutionMemberAccess(user_id=users[2].id, solution_id=solution.id, organization_id=solution.organization_id, role="write"),
                SolutionMemberAccess(
                    user_id=member.id,
                    solution_id=other_solution.id,
                    organization_id=solution.organization_id,
                    role="read",
                ),
            ],
        )
        await session.commit()

    # Act
    response = await clients[1].get(f"/api/v1/solutions/{solution.id}/members/{member.id}/access")

    # Assert
    assert response.status_code == HTTPStatus.OK
    assert response.json() == {"role": None, "revision_id": str(solution.deployed_revision_id)}


@pytest.mark.parametrize("missing", ["revision", "catalog"])
async def test_member_access_requires_a_deployed_catalog(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    permission_solution: tuple[Solution, User, User],
    missing: str,
) -> None:
    """Reject saved-role reads until a deployed permission catalog exists."""
    # Arrange
    solution, member, _foreign_owner = permission_solution
    async with session_scope() as session:
        session.add(SolutionMemberAccess(user_id=member.id, solution_id=solution.id, organization_id=solution.organization_id, role="read"))
        if missing == "revision":
            persisted = await session.get(Solution, solution.id)
            assert persisted is not None
            persisted.deployed_revision_id = None
        else:
            catalog = await session.get(PermissionCatalog, solution.deployed_revision_id)
            assert catalog is not None
            await session.delete(catalog)
        await session.commit()

    # Act
    response = await clients[1].get(f"/api/v1/solutions/{solution.id}/members/{member.id}/access")

    # Assert
    assert response.status_code == HTTPStatus.CONFLICT
    assert response.json() == {"detail": "Rebuild and deploy the Solution to load endpoint permissions"}


@pytest.mark.parametrize(("field", "value"), [("key", "POST /api/approve"), ("summary", "approve")])
async def test_legacy_catalog_requires_redeployment_before_permission_management(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    permission_solution: tuple[Solution, User, User],
    field: str,
    value: str,
) -> None:
    """Reject legacy permission reads and writes without changing stored access or catalog data."""
    # Arrange
    solution, member, _foreign_owner = permission_solution
    legacy: dict[str, object] = {"endpoints": [{"path": "/api/approve", "method": "POST", "roles": ["approver"], field: value}]}
    async with session_scope() as session:
        record = await session.get(PermissionCatalog, solution.deployed_revision_id)
        assert record is not None
        record.catalog = legacy
        session.add(SolutionMemberAccess(user_id=member.id, solution_id=solution.id, organization_id=solution.organization_id, role="read"))
        await session.commit()
    access_url = f"/api/v1/solutions/{solution.id}/members/{member.id}/access"

    # Act
    settings = await clients[1].get(f"/api/v1/solutions/{solution.id}/permissions")
    access = await clients[1].get(access_url)
    update = await clients[1].put(access_url, json={"role": "approver", "revision_id": str(solution.deployed_revision_id)})

    # Assert
    for response in (settings, access, update):
        assert response.status_code == HTTPStatus.CONFLICT
        assert response.json() == {"detail": "Rebuild and deploy the Solution to load endpoint permissions"}
    async with session_scope() as session:
        unchanged = await session.get(PermissionCatalog, solution.deployed_revision_id)
        assignment = await session.get(SolutionMemberAccess, (member.id, solution.id))
        assert unchanged is not None
        assert unchanged.catalog == legacy
        assert assignment is not None
        assert assignment.role == "read"


@pytest.mark.parametrize("membership", ["missing", "deleted-organization"])
async def test_member_access_checks_active_membership_before_missing_catalog(
    permission_solution: tuple[Solution, User, User],
    membership: str,
) -> None:
    """Keep membership rejection ahead of catalog availability for administrative reads."""
    # Arrange
    solution, member, _foreign_owner = permission_solution
    async with session_scope() as session:
        record = await session.get(PermissionCatalog, solution.deployed_revision_id)
        assert record is not None
        await session.delete(record)
        if membership == "missing":
            access = await session.get(UserOrganization, (member.id, solution.organization_id))
            assert access is not None
            await session.delete(access)
        else:
            organization = await session.get(Organization, solution.organization_id)
            assert organization is not None
            organization.deleted_at = datetime.now(UTC)
        await session.commit()

    # Act
    async with session_scope() as session:
        with pytest.raises(HTTPException) as error:
            await permissions.member(session, solution, member.id)

    # Assert
    assert error.value.status_code == HTTPStatus.FORBIDDEN
    assert error.value.detail == "Access required"


@pytest.mark.parametrize("assignment", ["missing", "disabled"])
@pytest.mark.parametrize("invalid", ["legacy", "malformed"])
async def test_runtime_catalog_validation_precedes_assignment_denial(
    permission_solution: tuple[Solution, User, User],
    assignment: str,
    invalid: str,
) -> None:
    """Reject invalid deployed catalogs even when the caller has no usable role."""
    # Arrange
    solution, member, _foreign_owner = permission_solution
    async with session_scope() as session:
        record = await session.get(PermissionCatalog, solution.deployed_revision_id)
        assert record is not None
        record.catalog = {"endpoints": [{"key": "GET /api/tasks"}]} if invalid == "legacy" else {"endpoints": "invalid"}
        if assignment == "disabled":
            session.add(SolutionMemberAccess(user_id=member.id, solution_id=solution.id, organization_id=solution.organization_id))
        await session.commit()

    # Act
    expected_error = HTTPException if invalid == "legacy" else ValidationError
    async with session_scope() as session:
        _, _, deployed, role = await organizations.solution_runtime_access(session, member.id, solution.id)
        with pytest.raises(expected_error) as error:
            permissions.resolve_runtime_access(deployed, role)
        with pytest.raises(expected_error):
            await permissions.member(session, solution, member.id)

    # Assert
    if isinstance(error.value, HTTPException):
        assert error.value.status_code == HTTPStatus.CONFLICT
        assert error.value.detail == "Rebuild and deploy the Solution to load endpoint permissions"


@pytest.mark.parametrize(
    ("catalog", "legacy"),
    [
        pytest.param(
            {"endpoints": [{"path": None, "method": "INVALID", "roles": "invalid", "summary": None}, None], "unexpected": True},
            True,
            id="legacy-mixed-invalid",
        ),
        pytest.param({"endpoints": [{"key": None}] * 513}, True, id="legacy-key-over-endpoint-limit"),
        pytest.param(
            {"endpoints": [{"path": "/api/tasks", "method": "GET", "roles": [], "unexpected": True}]},
            False,
            id="nonlegacy-extra",
        ),
        pytest.param({"endpoints": [], "key": "GET /api/tasks", "summary": None}, False, id="legacy-names-outside-endpoints"),
    ],
)
async def test_deployed_catalog_rejects_only_endpoint_legacy_fields_as_redeployment(
    permission_solution: tuple[Solution, User, User],
    catalog: dict[str, object],
    *,
    legacy: bool,
) -> None:
    """Preserve legacy rejection for mixed errors without translating unrelated malformed catalogs."""
    # Arrange
    solution, member, _foreign_owner = permission_solution
    async with session_scope() as session:
        record = await session.get(PermissionCatalog, solution.deployed_revision_id)
        assert record is not None
        record.catalog = catalog
        session.add(SolutionMemberAccess(user_id=member.id, solution_id=solution.id, organization_id=solution.organization_id, role="read"))
        await session.commit()

    # Act
    expected_error = HTTPException if legacy else ValidationError
    async with session_scope() as session:
        _, _, deployed, role = await organizations.solution_runtime_access(session, member.id, solution.id)
        with pytest.raises(expected_error) as error:
            permissions.resolve_runtime_access(deployed, role)
        with pytest.raises(expected_error) as member_error:
            await permissions.member(session, solution, member.id)

    # Assert
    for failure in (error.value, member_error.value):
        if isinstance(failure, HTTPException):
            assert failure.status_code == HTTPStatus.CONFLICT
            assert failure.detail == "Rebuild and deploy the Solution to load endpoint permissions"


@pytest.mark.parametrize("missing", ["assignment", "role", "revision", "catalog"])
async def test_runtime_requires_deployed_catalog_and_exact_caller_assignment(
    permission_solution: tuple[Solution, User, User],
    users: tuple[User, User, User],
    missing: str,
) -> None:
    """Never borrow another user's role or another Solution's deployed catalog."""
    # Arrange
    solution, member, _foreign_owner = permission_solution
    async with session_scope() as session:
        organization = await session.get(Organization, solution.organization_id)
        assert organization is not None
    other_solution = await create_solution(organization, name="other", catalog=Catalog(endpoints=[]))
    async with session_scope() as session:
        session.add_all(
            [
                SolutionMemberAccess(user_id=users[2].id, solution_id=solution.id, organization_id=solution.organization_id, role="write"),
                SolutionMemberAccess(
                    user_id=member.id,
                    solution_id=other_solution.id,
                    organization_id=solution.organization_id,
                    role="write",
                ),
            ],
        )
        if missing != "assignment":
            session.add(
                SolutionMemberAccess(
                    user_id=member.id,
                    solution_id=solution.id,
                    organization_id=solution.organization_id,
                    role=None if missing == "role" else "read",
                ),
            )
        if missing == "revision":
            solution.deployed_revision_id = None
            session.add(solution)
        elif missing == "catalog":
            record = await session.get(PermissionCatalog, solution.deployed_revision_id)
            assert record is not None
            await session.delete(record)
        await session.commit()

    # Act
    async with session_scope() as session:
        _, _, deployed, role = await organizations.solution_runtime_access(session, member.id, solution.id)
        with pytest.raises(HTTPException) as error:
            permissions.resolve_runtime_access(deployed, role)

    # Assert
    assert error.value.status_code == HTTPStatus.FORBIDDEN
    assert error.value.detail == "Solution access required"


async def test_permission_reads_use_deployed_catalog_instead_of_pending_revision(permission_solution: tuple[Solution, User, User]) -> None:
    """Keep runtime and administrative role reads fenced to the successful deployment."""
    # Arrange
    solution, member, _foreign_owner = permission_solution
    async with session_scope() as session:
        revision = Revision(solution_id=solution.id, image="ghcr.io/longlink/dashboard@sha256:pending", envs={})
        session.add(revision)
        await session.flush()
        session.add(PermissionCatalog(revision_id=revision.id, catalog={"endpoints": [{"key": "GET /api/tasks"}]}))
        persisted = await session.get(Solution, solution.id)
        assert persisted is not None
        persisted.desired_revision_id = revision.id
        session.add(
            SolutionMemberAccess(user_id=member.id, solution_id=solution.id, organization_id=solution.organization_id, role="approver"),
        )
        await session.commit()

    # Act
    async with session_scope() as session:
        _, _, deployed, role = await organizations.solution_runtime_access(session, member.id, solution.id)
        catalog, grants = permissions.resolve_runtime_access(deployed, role)
        access = await permissions.member(session, persisted, member.id)

    # Assert
    assert role == "approver"
    assert [catalog.endpoints[index].path for index in grants.endpoints] == ["/api/approve"]
    assert access == {"role": "approver", "revision_id": solution.deployed_revision_id}
