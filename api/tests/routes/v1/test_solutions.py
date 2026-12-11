import pytest
import asyncio
import pytest_asyncio
from http import HTTPStatus
from main import app
from uuid import UUID, uuid4
from httpx2 import AsyncClient, ASGITransport
from fastapi import HTTPException
from datetime import UTC, datetime
from sqlmodel import col
from factories import add_member, create_solution, fetch_operations, create_organization, assert_no_new_operations
from src.utils import images
from sqlalchemy import func, event, select
from sqlalchemy.orm import Mapper, selectinload
from src.models.roles import OrganizationRoles
from src.models.types import Image
from longlink.metadata import EnvironmentMetadata
from sqlalchemy.engine import Connection
from src.database.types import attr
from src.models.metadata import LongLinkMetadata
from src.models.statuses import Status
from longlink.permissions import Catalog
from src.database.session import session_scope
from src.database.services import solutions
from src.models.operations import OperationKind
from src.database.models.users import User
from src.database.models.solutions import Revision, Solution
from src.database.models.operations import Operation
from src.database.models.registries import RegistryConnection
from src.database.models.association import UserOrganization
from src.database.models.organizations import Organization


def mock_image_metadata(monkeypatch: pytest.MonkeyPatch, metadata: LongLinkMetadata | None = None) -> None:
    """Patch image inspection with deterministic test metadata."""
    # Share one fake for the registry boundary; callers pass only meaningful variants.
    resolved = (
        metadata
        if metadata is not None
        else LongLinkMetadata(image=Image("ghcr.io/longlink/dashboard@sha256:test"), permissions=Catalog(endpoints=[]))
    )

    async def inspect_image(_image: object, _connection: object | None = None) -> LongLinkMetadata:
        """Return the configured metadata response.

        Returns:
            The immutable image metadata selected by the fixture.

        """
        return resolved

    monkeypatch.setattr(images, "required_metadata", inspect_image)


async def test_list_apps_returns_requested_page_for_admin(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """Return only the requested administrator solution page."""
    # Arrange
    user = users[0]
    acme = await create_organization(user)
    globex = await create_organization(user, name="globex")
    created_solutions = [await create_solution(acme), await create_solution(globex, name="console")]

    # Act
    paged_response = await clients[0].get("/api/v1/solutions?page=2&page_size=1")

    # Assert
    assert paged_response.status_code == HTTPStatus.OK
    payload = paged_response.json()
    assert [item["id"] for item in payload["items"]] == [str(created_solutions[0].id)]
    assert payload["total"] == len(created_solutions)


async def test_list_solutions_omits_deleted_solutions_from_items_and_total(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """Exclude deleted Solutions from administrator list results and totals."""
    # Arrange
    organization = await create_organization(users[0])
    active_solution = await create_solution(organization, name="active")
    deleted_solution = await create_solution(organization, name="deleted")
    delete_response = await clients[0].delete(f"/api/v1/solutions/{deleted_solution.id}")
    assert delete_response.status_code == HTTPStatus.NO_CONTENT

    # Act
    response = await clients[0].get("/api/v1/solutions")

    # Assert
    assert response.status_code == HTTPStatus.OK
    payload = response.json()
    assert [item["id"] for item in payload["items"]] == [str(active_solution.id)]
    assert payload["total"] == 1


async def test_create_app_persists_desired_state_and_queues_reconciliation(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Persist Solution desired state and queue its compute Operation."""
    # Arrange
    user = users[0]
    organization = await create_organization(user)
    mock_image_metadata(
        monkeypatch,
        LongLinkMetadata(
            permissions=Catalog(endpoints=[]),
            image=Image("ghcr.io/longlink/dashboard@sha256:test"),
            environments=[EnvironmentMetadata(name="API_KEY", required=True)],
        ),
    )

    # Act
    response = await clients[0].post(
        f"/api/v1/organizations/{organization.id}/solutions",
        json={
            "name": "dashboard",
            "image": "ghcr.io/longlink/dashboard:latest",
            "description": "Dashboard app",
            "envs": {"API_KEY": "secret-value", "PORT": "8080"},
        },
    )

    # Assert
    assert response.status_code == HTTPStatus.NO_CONTENT

    async with session_scope() as session:
        persisted = await session.scalar(
            select(Solution).options(selectinload(attr(Solution.desired_revision))).where(col(Solution.organization_id) == organization.id),
        )
        assert persisted is not None
        assert persisted.status == Status.creating
        assert persisted.description == "Dashboard app"
        assert (persisted.created_id, persisted.updated_id) == (user.id, user.id)

        # Creation persists the resolved image without preallocating runtime secrets.
        assert persisted.image_desired == "ghcr.io/longlink/dashboard@sha256:test"
        assert persisted.secrets == {}
        assert persisted.desired_revision.envs == {"API_KEY": "secret-value", "PORT": "8080"}
        assert (persisted.desired_revision.created_id, persisted.desired_revision.updated_id) == (user.id, user.id)
        operation = await session.scalar(
            select(Operation).where(
                col(Operation.kind) == OperationKind.solution_deploy,
                col(Operation.target_id) == persisted.desired_revision_id,
            ),
        )
        assert operation is not None

        # Lifecycle work retains the authenticated command author's audit identity.
        assert (operation.created_id, operation.updated_id) == (user.id, user.id)


@pytest.mark.parametrize(("payment_method", "limit"), [(None, 10), ("pm_test", 100)])
async def test_create_app_enforces_the_per_organization_limit(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
    payment_method: str | None,
    limit: int,
) -> None:
    """Enforce and report the free or paid Organization's Solution limit."""
    # Arrange
    organization = await create_organization(users[0])
    async with session_scope() as session:
        organization.stripe_payment_method_id = payment_method
        session.add(organization)
        await session.commit()
    mock_image_metadata(monkeypatch)

    # Act
    responses = [
        await clients[0].post(
            f"/api/v1/organizations/{organization.id}/solutions",
            json={"name": f"dashboard-{number}", "image": "ghcr.io/longlink/dashboard:latest"},
        )
        for number in range(limit + 1)
    ]
    usage = await clients[0].get(f"/api/v1/organizations/{organization.id}/usage")

    # Assert
    assert [response.status_code for response in responses] == [HTTPStatus.NO_CONTENT] * limit + [HTTPStatus.CONFLICT]
    assert usage.status_code == HTTPStatus.OK
    assert usage.json()["max_solutions"] == limit
    assert usage.json()["solutions"] == limit
    async with session_scope() as session:
        result = await session.scalars(select(Solution).where(col(Solution.organization_id) == organization.id))
        solutions = result.all()
    assert len(solutions) == limit


@pytest.fixture
def inspected_image_metadata(monkeypatch: pytest.MonkeyPatch, metadata: LongLinkMetadata | None) -> None:
    """Control parsed metadata while retaining real missing-image translation."""

    async def inspect_image(_client: AsyncClient, _image: Image, _base: str, _connection: object | None = None) -> LongLinkMetadata | None:
        """Return the image parser result from the external registry boundary.

        Returns:
            The configured metadata or a missing image result.

        """
        return metadata

    monkeypatch.setattr(images, "inspect", inspect_image)


@pytest.mark.parametrize(
    ("metadata", "expected_status", "expected_detail"),
    [
        # Image inspection failures remain client-visible without creating a Solution.
        pytest.param(None, 404, "Image metadata not found", id="missing-metadata"),
        pytest.param(
            LongLinkMetadata(
                permissions=Catalog(endpoints=[]),
                image=Image("ghcr.io/longlink/dashboard@sha256:test"),
                environments=[EnvironmentMetadata(name="API_KEY", required=True)],
            ),
            422,
            # Valid image metadata can still require missing runtime configuration.
            "Solution environment does not satisfy required image variables: API_KEY",
            id="missing-required-environment",
        ),
    ],
)
@pytest.mark.usefixtures("inspected_image_metadata")
async def test_create_app_rejects_invalid_image_metadata(
    *,
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    expected_status: int,
    expected_detail: str,
) -> None:
    """Reject unavailable image metadata and missing required environment values."""
    # Arrange
    organization = await create_organization(users[0])

    previous_operations = await fetch_operations()

    # Act
    response = await clients[0].post(
        f"/api/v1/organizations/{organization.id}/solutions",
        json={"name": "dashboard", "image": "ghcr.io/longlink/dashboard:latest"},
    )

    # Assert
    assert response.status_code == expected_status
    assert response.json() == {"detail": expected_detail}
    async with session_scope() as session:
        assert await session.scalar(select(Solution).where(col(Solution.organization_id) == organization.id)) is None
    await assert_no_new_operations(previous_operations)


async def test_create_app_checks_organization_access_before_validating_payload(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Reject missing Organization access even when the request body is malformed."""
    # Arrange
    organization_id = UUID(int=1)

    async def unexpected_metadata(_image: Image, _connection: object | None = None) -> LongLinkMetadata:
        """Fail if invalid input reaches remote image inspection.

        Raises:
            AssertionError: Always, because invalid payloads must stop before registry access.

        """
        msg = "invalid solution payload must not inspect image metadata"
        raise AssertionError(msg)

    monkeypatch.setattr(images, "required_metadata", unexpected_metadata)

    # Act
    response = await clients[1].post(f"/api/v1/organizations/{organization_id}/solutions", json={"name": "dashboard"})

    # Assert
    assert response.status_code == HTTPStatus.FORBIDDEN
    assert response.json() == {"detail": "Access required"}


async def test_create_app_rejects_non_member_without_creating_state(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Reject solution creation before image inspection for non-members."""
    # Arrange
    organization = await create_organization(users[0])
    previous_operations = await fetch_operations()

    # Prevent unauthorized requests from reaching the external registry boundary.
    async def unexpected_metadata(_image: Image, _connection: object | None = None) -> LongLinkMetadata:
        """Fail if denied creation reaches remote image inspection.

        Raises:
            AssertionError: Always, because denied creation must stop before registry access.

        """
        msg = "denied solution creation must not inspect image metadata"
        raise AssertionError(msg)

    monkeypatch.setattr(images, "required_metadata", unexpected_metadata)

    # Act
    response = await clients[1].post(
        f"/api/v1/organizations/{organization.id}/solutions",
        json={"name": "dashboard", "image": "ghcr.io/longlink/dashboard:latest"},
    )

    # Assert
    assert response.status_code == HTTPStatus.FORBIDDEN
    assert response.json() == {"detail": "Access required"}
    async with session_scope() as session:
        assert await session.scalar(select(Solution).where(col(Solution.organization_id) == organization.id)) is None
    await assert_no_new_operations(previous_operations)


async def test_create_solution_accepts_duplicate_name_with_separate_lifecycle_work(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Keep same-named Solutions distinct within the same Organization."""
    # Arrange
    organization = await create_organization(users[0])
    original = await create_solution(organization, name="Dashboard")
    mock_image_metadata(monkeypatch)
    previous_operations = await fetch_operations()

    # Act
    response = await clients[0].post(
        f"/api/v1/organizations/{organization.id}/solutions",
        json={"name": "Dashboard", "image": "ghcr.io/longlink/dashboard:latest"},
    )

    # Assert
    assert response.status_code == HTTPStatus.NO_CONTENT
    async with session_scope() as session:
        result = await session.scalars(select(Solution).where(col(Solution.organization_id) == organization.id))
        solutions = result.all()
    [retained] = [solution for solution in solutions if solution.id == original.id]
    [duplicate] = [solution for solution in solutions if solution.id != original.id]
    assert retained.name == duplicate.name == "Dashboard"
    operations = await fetch_operations()
    previous_ids = {operation.id for operation in previous_operations}
    new_operations = [operation for operation in operations if operation.id not in previous_ids]
    assert len(new_operations) == 1
    assert new_operations[0].target_id == duplicate.desired_revision_id


@pytest_asyncio.fixture
async def secret_solution(
    users: tuple[User, User, User],
    banner: str | None,
) -> Solution:
    """Persist deployed and pending revisions containing private environment values.

    Returns:
        The Solution whose deployed banner differs from its pending revision.

    """
    # Persist runtime-only values with environment names deliberately out of alphabetical order.
    owner = users[0]
    organization = await create_organization(owner)
    image = "ghcr.io/longlink/dashboard@sha256:first"
    solution = await create_solution(organization, image=image, envs={"TOKEN": "runtime-secret", "API_KEY": "private-value"})
    async with session_scope() as session:
        current = await solutions.access(session, solution.id, owner.id)
        await solutions.deploy(
            session,
            current,
            owner.id,
            LongLinkMetadata(image=Image(image), banner=banner, permissions=Catalog(endpoints=[])),
            {"TOKEN": "runtime-secret", "API_KEY": "private-value"},
            registry_connection_id=None,
        )
        current.deployed_revision_id = current.desired_revision_id
        await solutions.deploy(
            session,
            current,
            owner.id,
            LongLinkMetadata(image=Image(image), banner="https://example.com/pending.png", permissions=Catalog(endpoints=[])),
            {"TOKEN": "runtime-secret", "API_KEY": "private-value"},
            registry_connection_id=None,
        )
        await session.commit()
    return solution


@pytest.fixture
def unchanged_image_metadata(monkeypatch: pytest.MonkeyPatch) -> None:
    """Resolve unchanged image metadata without registry I/O."""

    async def metadata(image: Image, _connection: object | None = None) -> LongLinkMetadata:
        """Resolve latest and the current digest to the same immutable test image.

        Returns:
            Metadata for the unchanged first image digest with an empty endpoint catalog.

        """
        assert image in {"ghcr.io/longlink/dashboard:latest", "ghcr.io/longlink/dashboard@sha256:first"}
        return LongLinkMetadata(image=Image("ghcr.io/longlink/dashboard@sha256:first"), permissions=Catalog(endpoints=[]))

    monkeypatch.setattr(images, "required_metadata", metadata)


@pytest.mark.parametrize("banner", [None, "https://example.com/deployed.png"])
@pytest.mark.usefixtures("unchanged_image_metadata")
async def test_solution_responses_do_not_expose_environment_secrets(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    secret_solution: Solution,
    banner: str | None,
) -> None:
    """Redact private environment values from authenticated response surfaces."""
    # Arrange
    organization_id = secret_solution.organization_id

    # Act
    # Read the administrator list and Organization solution response surfaces.
    list_response = await clients[0].get("/api/v1/solutions")
    organization_response = await clients[0].get(f"/api/v1/organizations/{organization_id}/solutions")

    # Assert
    # Response models must omit both the secret field and its raw value.
    assert list_response.status_code == HTTPStatus.OK
    assert organization_response.status_code == HTTPStatus.OK
    list_solutions = list_response.json()["items"]
    organization_solutions = organization_response.json()
    assert list_solutions[0]["banner"] == banner
    assert organization_solutions[0]["banner"] == banner
    assert all("secrets" not in item and "envs" not in item for item in list_solutions)
    assert all("secrets" not in item and "envs" not in item for item in organization_solutions)
    assert "runtime-secret" not in list_response.text
    assert "runtime-secret" not in organization_response.text
    assert "private-value" not in list_response.text
    assert "private-value" not in organization_response.text

    # The advisory update check must expose configured names without values.
    solution_id = list_solutions[0]["id"]
    check_response = await clients[0].get(f"/api/v1/solutions/{solution_id}/update")

    # Assert
    assert check_response.status_code == HTTPStatus.OK
    check_payload = check_response.json()
    assert check_payload["current_image"] == check_payload["metadata"]["image"] == "ghcr.io/longlink/dashboard@sha256:first"
    assert {"source", "image", "available"}.isdisjoint(check_payload)
    assert check_payload["configured_envs"] == ["API_KEY", "TOKEN"]
    assert "secrets" not in check_payload
    assert "envs" not in check_payload
    assert "runtime-secret" not in check_response.text
    assert "private-value" not in check_response.text


@pytest.mark.parametrize("banner", [None, "https://example.com/deployed.png"])
async def test_public_solution_visibility_preserves_secret_redaction(
    client: AsyncClient,
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    secret_solution: Solution,
    banner: str | None,
) -> None:
    """Require maintenance authority and hide private values throughout publication."""
    # Arrange
    solution_id = str(secret_solution.id)

    # Act and Assert
    # Public responses retain redaction, while publication requires maintenance authority.
    assert (await client.get(f"/api/v1/public/solutions/{solution_id}")).status_code == HTTPStatus.NOT_FOUND
    assert (await client.get("/api/v1/public/solutions")).json() == {"items": [], "total": 0}
    assert (await client.patch(f"/api/v1/solutions/{solution_id}/visibility", json={"public": True})).status_code == HTTPStatus.UNAUTHORIZED
    assert (
        await clients[2].patch(f"/api/v1/solutions/{solution_id}/visibility", json={"public": True})
    ).status_code == HTTPStatus.FORBIDDEN
    published = await clients[0].patch(f"/api/v1/solutions/{solution_id}/visibility", json={"public": True})
    assert published.status_code == HTTPStatus.OK
    assert published.json() == {"public": True}
    public_response = await client.get(f"/api/v1/public/solutions/{solution_id}")
    assert public_response.status_code == HTTPStatus.OK
    assert public_response.json()["public"] is True
    assert public_response.json()["banner"] == banner
    assert {"secrets", "envs", "image_desired", "desired_revision_id", "deployed_revision_id"}.isdisjoint(public_response.json())
    assert "runtime-secret" not in public_response.text
    assert "private-value" not in public_response.text
    page = (await client.get("/api/v1/public/solutions?page_size=1")).json()
    assert [item["id"] for item in page["items"]] == [solution_id]
    assert page["items"][0]["banner"] == banner
    assert page["total"] == 1
    unpublished = await clients[0].patch(f"/api/v1/solutions/{solution_id}/visibility", json={"public": False})
    assert unpublished.status_code == HTTPStatus.OK
    assert unpublished.json() == {"public": False}
    assert (await client.get(f"/api/v1/public/solutions/{solution_id}")).status_code == HTTPStatus.NOT_FOUND
    assert (await client.get("/api/v1/public/solutions")).json() == {"items": [], "total": 0}


@pytest.mark.parametrize("deleted_target", ["solution", "organization"])
async def test_public_solutions_hide_deleted_targets(client: AsyncClient, users: tuple[User, User, User], deleted_target: str) -> None:
    """Hide published metadata when either the Solution or its parent is tombstoned."""
    # Arrange
    organization = await create_organization(users[0])
    solution = await create_solution(organization)
    async with session_scope() as session:
        published = await session.get(Solution, solution.id)
        assert published is not None
        published.public = True
        await session.commit()
    assert (await client.get(f"/api/v1/public/solutions/{solution.id}")).status_code == HTTPStatus.OK

    # Tombstone the parent independently so its visibility predicate is exercised before child cleanup.
    async with session_scope() as session:
        if deleted_target == "solution":
            target = await session.get(Solution, solution.id)
        else:
            target = await session.get(Organization, organization.id)
        assert target is not None
        target.deleted_at = datetime.now(UTC)
        await session.commit()

    # Act
    detail = await client.get(f"/api/v1/public/solutions/{solution.id}")
    page = await client.get("/api/v1/public/solutions")
    missing = await client.get(f"/api/v1/public/solutions/{uuid4()}")

    # Assert
    assert detail.status_code == missing.status_code == HTTPStatus.NOT_FOUND
    assert detail.json() == missing.json() == {"detail": "Solution not found"}
    assert page.status_code == HTTPStatus.OK
    assert page.json() == {"items": [], "total": 0}


async def test_create_app_returns_403_for_regular_member(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Reject solution creation when the organization member lacks deployment permissions."""
    # Arrange
    owner = users[0]
    regular_member = users[1]
    organization = await create_organization(owner)
    await add_member(user=regular_member, organization=organization, role=OrganizationRoles.write)
    previous_operations = await fetch_operations()

    async def unexpected_metadata(_image: Image, _connection: object | None = None) -> LongLinkMetadata:
        """Fail if denied creation reaches remote image inspection.

        Raises:
            AssertionError: Always, because denied creation must stop before registry access.

        """
        msg = "denied solution creation must not inspect image metadata"
        raise AssertionError(msg)

    monkeypatch.setattr(images, "required_metadata", unexpected_metadata)

    # Act
    response = await clients[1].post(
        f"/api/v1/organizations/{organization.id}/solutions",
        json={"name": "dashboard", "image": "ghcr.io/longlink/dashboard:latest"},
    )

    # Assert
    assert response.status_code == HTTPStatus.FORBIDDEN
    assert response.json() == {"detail": "Permission required"}
    async with session_scope() as session:
        assert await session.scalar(select(Solution).where(col(Solution.organization_id) == organization.id)) is None
    await assert_no_new_operations(previous_operations)


async def test_create_app_allows_maintainer(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Allow maintainers to create solutions."""
    # Arrange
    owner, maintainer = users[0], users[1]
    organization = await create_organization(owner)
    await add_member(user=maintainer, organization=organization, role=OrganizationRoles.maintain)
    mock_image_metadata(monkeypatch)

    # Act
    response = await clients[1].post(
        f"/api/v1/organizations/{organization.id}/solutions",
        json={"name": "dashboard", "image": "ghcr.io/longlink/dashboard:latest"},
    )

    # Assert
    assert response.status_code == HTTPStatus.NO_CONTENT

    # Verify committed creation and deployment work belong to the authenticated maintainer.
    async with session_scope() as session:
        persisted = await session.scalar(
            select(Solution).options(selectinload(attr(Solution.desired_revision))).where(col(Solution.organization_id) == organization.id),
        )
        assert persisted is not None
        assert (persisted.created_id, persisted.updated_id) == (maintainer.id, maintainer.id)
        assert persisted.desired_revision_id is not None
        assert persisted.desired_revision is not None
        assert persisted.desired_revision.solution_id == persisted.id

        # Attribute the immutable release to the authenticated command author.
        assert (persisted.desired_revision.created_id, persisted.desired_revision.updated_id) == (maintainer.id, maintainer.id)
        operation = await session.scalar(
            select(Operation).where(
                col(Operation.kind) == OperationKind.solution_deploy,
                col(Operation.target_id) == persisted.desired_revision_id,
            ),
        )
        assert operation is not None
        assert (operation.created_id, operation.updated_id) == (maintainer.id, maintainer.id)


@pytest.mark.parametrize("client_index", [pytest.param(0, id="owner"), pytest.param(1, id="maintain-member")])
async def test_get_app_logs_returns_pod_logs(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    client_index: int,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Return recent pod logs to owners and maintain members through their compute cluster."""
    # Arrange
    user = users[0]
    organization = await create_organization(user)
    app = await create_solution(organization)
    await add_member(user=users[1], organization=organization, role=OrganizationRoles.maintain)
    captured: dict[str, UUID | str] = {}

    async def logs(_client: object, organization_id: UUID, solution_id: UUID) -> list[str]:
        """Record the requested Solution and return its recent output.

        Returns:
            The two fixed recent log lines.

        """
        captured["logs"] = solution_id
        captured["organization"] = organization_id
        return ["line 1", "line 2"]

    async def cluster_api(_kubeconfig: object) -> object:
        """Return an opaque cluster connection for log retrieval.

        Returns:
            An opaque object consumed by the controlled log adapter.

        """
        return object()

    monkeypatch.setattr("src.routes.v1.solutions.client.api", cluster_api)
    monkeypatch.setattr("src.routes.v1.solutions.solution_resources.logs", logs)

    # Act
    response = await clients[client_index].get(f"/api/v1/solutions/{app.id}/logs")

    # Assert
    assert response.status_code == HTTPStatus.OK
    assert response.json() == ["line 1", "line 2"]
    assert captured["logs"] == app.id
    assert captured["organization"] == organization.id


@pytest.mark.parametrize(
    ("role", "expected_detail"),
    [
        pytest.param(None, "Access required", id="non-member"),
        pytest.param(OrganizationRoles.read, "Permission required", id="read-member"),
        # Write access alone cannot perform lifecycle maintenance.
        pytest.param(OrganizationRoles.write, "Permission required", id="write-member"),
    ],
)
async def test_app_logs_reject_non_maintainers_before_constructing_kubernetes(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    role: OrganizationRoles | None,
    expected_detail: str,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Reject non-members and write members before reaching the compute cluster."""
    # Arrange
    owner, member = users[0], users[1]
    organization = await create_organization(owner)
    app = await create_solution(organization)
    if role is not None:
        await add_member(user=member, organization=organization, role=role)

    async def unexpected_kubernetes(*_args: object) -> object:
        """Fail if authorization reaches the external cluster boundary.

        Raises:
            AssertionError: Always, because denied log access must stop before cluster construction.

        """
        msg = "Kubernetes client was constructed"
        raise AssertionError(msg)

    monkeypatch.setattr("src.routes.v1.solutions.client.api", unexpected_kubernetes)

    # Act
    response = await clients[1].get(f"/api/v1/solutions/{app.id}/logs")

    # Assert
    assert response.status_code == HTTPStatus.FORBIDDEN
    assert response.json() == {"detail": expected_detail}


@pytest.mark.parametrize("failure_stage", ["construction", "retrieval"])
async def test_app_logs_return_unavailable_when_backend_fails(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
    failure_stage: str,
) -> None:
    """Hide provider diagnostics when client construction or log retrieval fails."""
    # Arrange
    owner = users[0]
    organization = await create_organization(owner)
    app = await create_solution(organization)

    async def unavailable_kubernetes(_kubeconfig: object) -> object:
        """Fail at the configured Kubernetes boundary.

        Returns:
            An opaque cluster object when client construction is not the failing boundary.

        Raises:
            RuntimeError: If the scenario fails Kubernetes client construction.

        """
        # Keep construction and retrieval failures as distinct provider scenarios.
        if failure_stage == "construction":
            msg = "cluster credential unavailable"
            raise RuntimeError(msg)
        return object()

    async def unavailable_logs(_client: object, _organization_id: UUID, _solution_id: UUID) -> list[str]:
        """Fail retrieval separately from client construction.

        Raises:
            RuntimeError: Always, to model log retrieval failure after client construction.

        """
        msg = "logs unavailable"
        raise RuntimeError(msg)

    monkeypatch.setattr("src.routes.v1.solutions.client.api", unavailable_kubernetes)
    monkeypatch.setattr("src.routes.v1.solutions.solution_resources.logs", unavailable_logs)

    # Act
    response = await clients[0].get(f"/api/v1/solutions/{app.id}/logs")

    # Assert
    assert response.status_code == HTTPStatus.SERVICE_UNAVAILABLE
    assert response.json() == {"detail": "Solution logs unavailable"}
    assert "cluster credential unavailable" not in response.text


async def test_solution_logs_reject_deleted_solution_before_constructing_kubernetes(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Reject runtime logs for deleted Solutions before reaching Kubernetes."""
    # Arrange
    organization = await create_organization(users[0])
    solution = await create_solution(organization)
    delete_response = await clients[0].delete(f"/api/v1/solutions/{solution.id}")
    assert delete_response.status_code == HTTPStatus.NO_CONTENT

    async def unexpected_kubernetes(*_args: object) -> object:
        """Fail if a deleted Solution reaches the cluster boundary.

        Raises:
            AssertionError: Always, because deleted Solutions must not access the cluster.

        """
        msg = "Kubernetes client was constructed"
        raise AssertionError(msg)

    monkeypatch.setattr("src.routes.v1.solutions.client.api", unexpected_kubernetes)

    # Act
    response = await clients[0].get(f"/api/v1/solutions/{solution.id}/logs")

    # Assert
    assert response.status_code == HTTPStatus.FORBIDDEN
    assert response.json() == {"detail": "Access required"}


async def test_delete_solution_soft_deletes_and_queues_reconciliation(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """Soft-delete a Solution and queue its reconciliation operation."""
    # Arrange
    user = users[0]
    organization = await create_organization(user)
    app = await create_solution(organization)

    # Act
    response = await clients[0].delete(f"/api/v1/solutions/{app.id}")

    # Assert
    assert response.status_code == HTTPStatus.NO_CONTENT
    async with session_scope() as session:
        deleted_solution = await session.get(Solution, app.id)
        operation = await session.scalar(
            select(Operation).where(col(Operation.kind) == OperationKind.solution_delete, col(Operation.target_id) == app.id),
        )
        assert deleted_solution is not None
        assert deleted_solution.deleted_at is not None
        assert deleted_solution.updated_at >= deleted_solution.deleted_at

        # Tombstone audit metadata identifies the authenticated deleting user.
        assert (deleted_solution.deleted_id, deleted_solution.updated_id) == (user.id, user.id)
        assert operation is not None
        assert (operation.created_id, operation.updated_id) == (user.id, user.id)


async def test_delete_solution_rejects_write_member_without_mutating_solution(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """Reject write members from deleting a Solution or queueing cleanup."""
    # Arrange
    owner, member = users[0], users[1]
    organization = await create_organization(owner)
    app = await create_solution(organization)
    await add_member(user=member, organization=organization, role=OrganizationRoles.write)

    # Act
    response = await clients[1].delete(f"/api/v1/solutions/{app.id}")

    # Assert
    assert response.status_code == HTTPStatus.FORBIDDEN
    assert response.json() == {"detail": "Permission required"}
    async with session_scope() as session:
        solution = await session.get(Solution, app.id)
        operation = await session.scalar(
            select(Operation).where(col(Operation.kind) == OperationKind.solution_delete, col(Operation.target_id) == app.id),
        )
        assert solution is not None
        assert solution.deleted_at is None

        # Rejected commands must not enqueue lifecycle work.
        assert operation is None


async def test_list_solutions_rejects_anonymous_without_admin_lookup(client: AsyncClient) -> None:
    """Reject unauthenticated solution listing before administrator checks."""
    # Act
    response = await client.get("/api/v1/solutions")

    # Assert
    assert response.status_code == HTTPStatus.UNAUTHORIZED
    assert response.json() == {"detail": "Not authenticated"}


async def test_create_solution_rejects_invalid_payload_without_mutating_state(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """Reject malformed creation payloads before persisting Solution state or work."""
    # Arrange
    organization = await create_organization(users[0])
    previous_operations = await fetch_operations()

    # Act
    response = await clients[0].post(
        f"/api/v1/organizations/{organization.id}/solutions",
        json={"name": "dashboard", "image": "ghcr.io/longlink/dashboard:latest", "description": "x" * 256},
    )

    # Assert
    assert response.status_code == HTTPStatus.UNPROCESSABLE_ENTITY
    async with session_scope() as session:
        assert await session.scalar(select(Solution).where(col(Solution.organization_id) == organization.id)) is None
    await assert_no_new_operations(previous_operations)


async def test_create_solution_accepts_long_display_name(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Accept display names beyond the former slug length limit."""
    # Arrange
    organization = await create_organization(users[0])
    previous_operations = await fetch_operations()

    async def inspect_image(_image: Image, _connection: object | None = None) -> LongLinkMetadata:
        """Return valid immutable image metadata.

        Returns:
            Metadata for the fixed test digest with an empty endpoint catalog.

        """
        return LongLinkMetadata(image=Image("ghcr.io/longlink/dashboard@sha256:test"), permissions=Catalog(endpoints=[]))

    monkeypatch.setattr(images, "required_metadata", inspect_image)

    # Act
    response = await clients[0].post(
        f"/api/v1/organizations/{organization.id}/solutions",
        json={"name": "a" * 70, "image": "ghcr.io/longlink/dashboard:latest"},
    )

    # Assert
    assert response.status_code == HTTPStatus.NO_CONTENT
    async with session_scope() as session:
        solution = await session.scalar(select(Solution).where(col(Solution.organization_id) == organization.id))
        assert solution is not None
        assert solution.name == "a" * 70
    operations = await fetch_operations()
    previous_ids = {operation.id for operation in previous_operations}
    new_operations = [operation for operation in operations if operation.id not in previous_ids]
    assert len(new_operations) == 1
    assert new_operations[0].target_id == solution.desired_revision_id


async def test_solution_plugin_export_is_not_available(client: AsyncClient) -> None:
    """Keep the retired per-Solution installation flow unavailable."""
    # Act
    response = await client.get(f"/api/v1/solutions/{UUID(int=1)}/plugin")

    # Assert
    assert response.status_code == HTTPStatus.NOT_FOUND


async def test_update_rejects_stale_revision(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Reject stale revision submissions before inspecting image metadata."""
    # Arrange
    organization = await create_organization(users[0])
    solution = await create_solution(organization, envs={"KEEP": "private-value", "DROP": "old-value"})
    url = f"/api/v1/solutions/{solution.id}/update"

    async def unexpected_metadata(_image: Image, _connection: object | None = None) -> LongLinkMetadata:
        """Fail if a stale submission reaches image resolution.

        Raises:
            AssertionError: Always, because stale revision review must stop before image resolution.

        """
        msg = "stale update must not inspect image metadata"
        raise AssertionError(msg)

    monkeypatch.setattr(images, "required_metadata", unexpected_metadata)

    # Act
    stale_response = await clients[0].post(url, json={"expected_revision_id": str(uuid4())})

    # Assert
    assert stale_response.status_code == HTTPStatus.CONFLICT


async def test_update_rejects_solution_without_desired_revision(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Reject update inspection when the Solution has no desired revision snapshot."""
    # Arrange
    organization = await create_organization(users[0])
    solution = await create_solution(organization)
    url = f"/api/v1/solutions/{solution.id}/update"
    async with session_scope() as session:
        current = await session.get(Solution, solution.id)
        assert current is not None
        current.desired_revision_id = None
        await session.commit()

    async def unexpected_metadata(_image: Image, _connection: object | None = None) -> LongLinkMetadata:
        """Fail if a revision-less candidate reaches image resolution.

        Raises:
            AssertionError: Always, because an absent desired revision must stop before image resolution.

        """
        msg = "revision-less update must not inspect image metadata"
        raise AssertionError(msg)

    monkeypatch.setattr(images, "required_metadata", unexpected_metadata)

    # Act
    get_response = await clients[0].get(url)
    post_response = await clients[0].post(url, json={})

    # Assert
    assert get_response.status_code == HTTPStatus.CONFLICT
    assert get_response.json() == {"detail": "Solution has no desired revision"}
    assert post_response.status_code == HTTPStatus.CONFLICT
    assert post_response.json() == {"detail": "Solution has no desired revision"}


async def test_update_allows_unchanged_deployments(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Follow latest and preserve environment values while allowing unchanged deployments."""
    # Arrange
    organization = await create_organization(users[0])
    solution = await create_solution(organization, envs={"KEEP": "private-value", "DROP": "old-value"})
    url = f"/api/v1/solutions/{solution.id}/update"
    source = "ghcr.io/longlink/dashboard:latest"
    resolved = LongLinkMetadata(image=Image("ghcr.io/longlink/dashboard@sha256:first"), permissions=Catalog(endpoints=[]))

    async def metadata(image: Image, _connection: object | None = None) -> LongLinkMetadata:
        """Require latest at the external registry boundary.

        Returns:
            The configured latest-image metadata after validating the requested reference.

        """
        assert image == source
        return resolved

    monkeypatch.setattr(images, "required_metadata", metadata)

    # Verify the first update saves the resolved digest while preserving environment values.
    initial_response = await clients[0].post(url, json={})
    assert initial_response.status_code == HTTPStatus.NO_CONTENT
    async with session_scope() as session:
        current = await session.get(Solution, solution.id)
        assert current is not None
        revision = await session.get(Revision, current.desired_revision_id)
        assert revision is not None
        assert revision.image == resolved.image
        assert revision.envs == {"KEEP": "private-value", "DROP": "old-value"}

    # Act
    unchanged_response = await clients[0].post(url, json={"envs": {"KEEP": "private-value"}})
    repeat_response = await clients[0].post(url, json={})

    # Assert
    assert unchanged_response.status_code == HTTPStatus.NO_CONTENT
    assert repeat_response.status_code == HTTPStatus.NO_CONTENT
    async with session_scope() as session:
        revision_count = await session.scalar(select(func.count()).select_from(Revision).where(col(Revision.solution_id) == solution.id))
        assert revision_count == 1 + len([initial_response, unchanged_response, repeat_response])


async def test_update_reresolves_moved_tag_and_enforces_required_envs(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Re-resolve a moved tag on submission and enforce its new required variables."""
    # Arrange
    organization = await create_organization(users[0])
    solution = await create_solution(organization, envs={"KEEP": "private-value", "DROP": "old-value"})
    url = f"/api/v1/solutions/{solution.id}/update"
    resolved = LongLinkMetadata(image=Image("ghcr.io/longlink/dashboard@sha256:first"), permissions=Catalog(endpoints=[]))
    inspected: list[str] = []

    async def metadata(image: Image, _connection: object | None = None) -> LongLinkMetadata:
        """Resolve the current candidate metadata at the external boundary.

        Returns:
            The current candidate's configured immutable metadata.

        """
        inspected.append(image)
        return resolved

    monkeypatch.setattr(images, "required_metadata", metadata)
    assert (await clients[0].post(url, json={})).status_code == HTTPStatus.NO_CONTENT

    # Snapshot the committed release and queued work before any rejected update.
    async with session_scope() as session:
        current = await session.get(Solution, solution.id, options=(selectinload(attr(Solution.desired_revision)),))
        assert current is not None
        previous_revision = current.desired_revision
        result = await session.scalars(select(col(Revision.id)).where(col(Revision.solution_id) == solution.id))
        previous_revisions = set(result.all())
    previous_operations = await fetch_operations()

    # Act: the advisory check observes the moved tag without persisting it.
    resolved = LongLinkMetadata(image=Image("ghcr.io/longlink/dashboard@sha256:candidate"), permissions=Catalog(endpoints=[]))
    check = await clients[0].get(url)

    # Assert the check is advisory before enforcing the new requirements.
    assert check.json()["current_image"] == "ghcr.io/longlink/dashboard@sha256:first"
    assert check.json()["metadata"]["image"] == resolved.image

    # Arrange the final requirements.
    resolved = LongLinkMetadata(
        permissions=Catalog(endpoints=[]),
        image=Image("ghcr.io/longlink/dashboard@sha256:final"),
        environments=[EnvironmentMetadata(name="NEW", required=True), EnvironmentMetadata(name="KEEP", required=True)],
    )

    for envs in ({}, {"LONGLINK_KEY": "private-value"}, {"NEW": "new-value", "KEEP": None}):
        # Act
        response = await clients[0].post(url, json={"envs": envs} if envs else {})

        # Assert
        assert response.status_code == HTTPStatus.UNPROCESSABLE_ENTITY
        if not envs:
            assert "NEW" in response.text
        assert "private-value" not in response.text
        async with session_scope() as session:
            current = await session.get(Solution, solution.id, options=(selectinload(attr(Solution.desired_revision)),))
            assert current is not None
            assert current.desired_revision_id == previous_revision.id
            assert current.desired_revision.envs == previous_revision.envs
            result = await session.scalars(select(col(Revision.id)).where(col(Revision.solution_id) == solution.id))
            assert set(result.all()) == previous_revisions
        await assert_no_new_operations(previous_operations)

    # Act
    response = await clients[0].post(url, json={"envs": {"NEW": "new-value", "DROP": None}})

    # Assert
    assert response.status_code == HTTPStatus.NO_CONTENT
    async with session_scope() as session:
        current = await session.get(Solution, solution.id, options=(selectinload(attr(Solution.desired_revision)),))
        assert current is not None

        # Published releases use the inspected immutable image, not the mutable request tag.
        assert current.desired_revision.image == resolved.image

        # Environment patches preserve retained values in the new immutable snapshot.
        assert current.desired_revision.envs == {"KEEP": "private-value", "NEW": "new-value"}
        assert current.deployment_pending
        prior = await session.get(Revision, solution.desired_revision_id)
        assert prior is not None
        assert prior.envs == {"KEEP": "private-value", "DROP": "old-value"}
    assert inspected[-1] == "ghcr.io/longlink/dashboard:latest"


# Update inspection requires active maintenance access.
UPDATE_CHECK_REJECTIONS = [
    pytest.param(None, 403, "Access required", id="non-member"),
    pytest.param(OrganizationRoles.read, 403, "Permission required", id="read-member"),
    pytest.param(OrganizationRoles.write, 403, "Permission required", id="write-member"),
]


@pytest_asyncio.fixture
async def denied_update_solution(
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
    role: OrganizationRoles | None,
) -> Solution:
    """Create a Solution without maintenance access and prohibit registry inspection.

    Returns:
        The Solution whose update requests must be denied.

    """
    organization = await create_organization(users[0])
    solution = await create_solution(organization)
    if role is not None:
        async with session_scope() as session:
            session.add(UserOrganization(user_id=users[1].id, organization_id=organization.id, role=role))
            await session.commit()

    async def unexpected_metadata(_image: Image, _connection: object | None = None) -> LongLinkMetadata:
        """Fail if denied inspection reaches remote image resolution.

        Raises:
            AssertionError: Always, because denied inspection must stop before image resolution.

        """
        msg = "denied update check must not inspect image metadata"
        raise AssertionError(msg)

    monkeypatch.setattr(images, "required_metadata", unexpected_metadata)
    return solution


@pytest.mark.parametrize(("role", "status", "detail"), UPDATE_CHECK_REJECTIONS)
async def test_update_check_rejects_callers_without_maintain_access(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    denied_update_solution: Solution,
    status: int,
    detail: str,
) -> None:
    """Require maintain access before inspecting or re-resolving a desired release."""
    # Arrange
    url = f"/api/v1/solutions/{denied_update_solution.id}/update"

    # Act
    get_response = await clients[1].get(url)
    post_response = await clients[1].post(url, json={})

    # Assert
    assert get_response.status_code == status
    assert get_response.json() == {"detail": detail}
    assert post_response.status_code == status
    assert post_response.json() == {"detail": detail}


async def test_update_check_allows_maintainer_without_registry_oracle(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Inspect a private release without waiting for unrelated command locks."""
    # Arrange
    organization = await create_organization(users[0])
    solution = await create_solution(organization)
    async with session_scope() as session:
        session.add(UserOrganization(user_id=users[1].id, organization_id=organization.id, role=OrganizationRoles.maintain))
        connection = RegistryConnection(organization_id=organization.id, username="maintainer", credential="registry-secret")
        session.add(connection)
        await session.flush()
        current = await solutions.access(session, solution.id, users[0].id)
        await solutions.deploy(
            session,
            current,
            users[0].id,
            LongLinkMetadata(image=Image("ghcr.io/longlink/dashboard@sha256:private"), permissions=Catalog(endpoints=[])),
            {},
            registry_connection_id=connection.id,
        )
        await session.commit()
    url = f"/api/v1/solutions/{solution.id}/update"

    async def metadata(image: Image, _connection: object | None = None) -> LongLinkMetadata:
        """Resolve metadata for the persisted source at the external boundary.

        Returns:
            The requested source image with an empty endpoint catalog.

        """
        return LongLinkMetadata(image=image, permissions=Catalog(endpoints=[]))

    monkeypatch.setattr(images, "required_metadata", metadata)

    # Act
    async with session_scope() as session:
        await solutions.access(session, solution.id, users[0].id)
        response = await asyncio.wait_for(clients[1].get(url), timeout=2)

    # Assert
    assert response.status_code == HTTPStatus.OK
    assert response.json()["configured_envs"] == []


@pytest.mark.parametrize("method", ["GET", "POST"])
async def test_release_inspection_revalidates_concurrent_desired_changes(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
    method: str,
) -> None:
    """Reject stale candidates without holding command locks across registry waits."""
    organization = await create_organization(users[0])
    solution = await create_solution(organization)
    metadata = LongLinkMetadata(image=Image("ghcr.io/longlink/dashboard@sha256:new"), permissions=Catalog(endpoints=[]))
    replacement_id = None

    async def inspect(_image: Image, _connection: object | None = None) -> LongLinkMetadata:
        """Commit a competing command while the original lookup is still waiting.

        Returns:
            The inspected image metadata after committing the competing command.

        """
        nonlocal replacement_id
        async with session_scope() as session:
            current = await solutions.access(session, solution.id, users[0].id)
            revision = await session.get(Revision, current.desired_revision_id)
            assert revision is not None
            await solutions.deploy(
                session,
                current,
                users[0].id,
                metadata,
                {**revision.envs, "OTHER": "concurrent-secret"},
                registry_connection_id=revision.registry_connection_id,
            )
            replacement_id = current.desired_revision_id
            await session.commit()
        return metadata

    # Suspend only registry inspection to exercise real optimistic revision checks.
    monkeypatch.setattr(images, "required_metadata", inspect)
    url = f"/api/v1/solutions/{solution.id}/update"
    response = await clients[0].request(method, url, json={})
    assert response.status_code == HTTPStatus.CONFLICT
    async with session_scope() as session:
        current = await session.get(Solution, solution.id, options=(selectinload(attr(Solution.desired_revision)),))
        assert current is not None
        assert current.desired_revision_id == replacement_id
        assert current.desired_revision.envs == {"OTHER": "concurrent-secret"}


# Recheck authorization after every unlocked metadata lookup.
@pytest.mark.parametrize("method", ["GET", "POST"])
async def test_release_inspection_rejects_demotion_during_metadata_wait(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
    method: str,
) -> None:
    """Recheck committed membership after candidate inspection."""
    # Arrange
    organization = await create_organization(users[0])
    solution = await create_solution(organization, envs={"KEEP": "private-value"})
    async with session_scope() as session:
        session.add(UserOrganization(user_id=users[1].id, organization_id=organization.id, role=OrganizationRoles.maintain))
        await session.commit()
        result = await session.scalars(select(col(Revision.id)).where(col(Revision.solution_id) == solution.id))
        previous_revisions = set(result.all())
    previous_operations = await fetch_operations()

    # Keep the inspected candidate distinct from the concurrently desired image.
    candidate = LongLinkMetadata(image=Image("ghcr.io/longlink/dashboard@sha256:candidate"), permissions=Catalog(endpoints=[]))

    async def metadata(_image: Image, _connection: object | None = None) -> LongLinkMetadata:
        """Commit demotion while the request has released its registry-wait transaction.

        Returns:
            The candidate metadata after committing the caller's demotion.

        """
        # Revoke the otherwise valid maintainer during the external wait.
        async with session_scope() as session:
            membership = await session.get(UserOrganization, (users[1].id, organization.id))
            assert membership is not None
            membership.role = OrganizationRoles.read
            await session.commit()

        return candidate

    monkeypatch.setattr(images, "required_metadata", metadata)

    # Act
    response = await clients[1].request(
        method,
        f"/api/v1/solutions/{solution.id}/update",
        json={"expected_revision_id": str(solution.desired_revision_id)},
    )

    # Assert
    assert response.status_code == HTTPStatus.FORBIDDEN
    assert response.json() == {"detail": "Permission required"}
    async with session_scope() as session:
        current = await session.get(Solution, solution.id, options=(selectinload(attr(Solution.desired_revision)),))
        assert current is not None
        assert current.desired_revision_id == solution.desired_revision_id
        assert current.desired_revision.envs == {"KEEP": "private-value"}
        result = await session.scalars(select(col(Revision.id)).where(col(Revision.solution_id) == solution.id))

        # Rejected updates must not leave an extra immutable revision behind.
        assert set(result.all()) == previous_revisions

    # Revision conflicts cannot schedule deployment work.
    await assert_no_new_operations(previous_operations)


@pytest_asyncio.fixture
async def deleted_organization_release(
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> Solution:
    """Delete a private release's Organization during remote metadata inspection.

    Returns:
        The persisted private release before the deletion race.

    """
    organization = await create_organization(users[0])
    solution = await create_solution(organization, envs={"KEEP": "private-value"})
    async with session_scope() as session:
        connection = RegistryConnection(organization_id=organization.id, username="maintainer", credential="registry-secret")
        session.add(connection)
        await session.flush()
        current = await solutions.access(session, solution.id, users[0].id)
        await solutions.deploy(
            session,
            current,
            users[0].id,
            LongLinkMetadata(image=Image("ghcr.io/longlink/dashboard@sha256:private"), permissions=Catalog(endpoints=[])),
            {"KEEP": "private-value"},
            registry_connection_id=connection.id,
        )
        await session.commit()

    async def metadata(_image: Image, _connection: object | None = None) -> LongLinkMetadata:
        """Tombstone the parent during the unlocked registry wait.

        Returns:
            Valid candidate image metadata after tombstoning the parent Organization.

        """
        async with session_scope() as session:
            parent = await session.get(Organization, organization.id)
            assert parent is not None
            parent.deleted_at = datetime.now(UTC)
            await session.commit()
        return LongLinkMetadata(image=Image("ghcr.io/longlink/dashboard@sha256:candidate"), permissions=Catalog(endpoints=[]))

    monkeypatch.setattr(images, "required_metadata", metadata)
    return current


@pytest.mark.parametrize(("method", "status", "detail"), [("GET", 403, "Access required"), ("POST", 409, "Organization is not available")])
async def test_release_inspection_rejects_organization_deletion_during_metadata_wait(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    deleted_organization_release: Solution,
    method: str,
    status: int,
    detail: str,
) -> None:
    """Reject a private release after its Organization is deleted without changing deployment state."""
    # Arrange
    solution = deleted_organization_release
    async with session_scope() as session:
        result = await session.scalars(select(col(Revision.id)).where(col(Revision.solution_id) == solution.id))
        previous_revisions = set(result.all())
    previous_operations = await fetch_operations()

    # Act
    response = await clients[0].request(
        method,
        f"/api/v1/solutions/{solution.id}/update",
        json={"expected_revision_id": str(solution.desired_revision_id), "envs": {"NEW": "new-value"}},
    )

    # Assert
    assert response.status_code == status
    assert response.json() == {"detail": detail}
    async with session_scope() as session:
        current = await session.get(Solution, solution.id, options=(selectinload(attr(Solution.desired_revision)),))
        assert current is not None
        assert current.status == solution.status
        assert current.deployed_revision_id == solution.deployed_revision_id
        assert current.desired_revision_id == solution.desired_revision_id
        assert current.desired_revision.envs == {"KEEP": "private-value"}
        result = await session.scalars(select(col(Revision.id)).where(col(Revision.solution_id) == solution.id))
        assert set(result.all()) == previous_revisions
    await assert_no_new_operations(previous_operations)


async def test_update_rolls_back_revision_and_pointer_after_queue_insert_failure(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """A late queue write failure must leave the complete committed release unchanged."""
    # Arrange
    organization = await create_organization(users[0])
    solution = await create_solution(organization, envs={"KEEP": "private-value"})
    async with session_scope() as session:
        result = await session.scalars(select(col(Revision.id)).where(col(Revision.solution_id) == solution.id))
        previous_revisions = set(result.all())
    previous_operations = await fetch_operations()
    inserted_targets: list[UUID] = []

    async def metadata(_image: Image, _connection: object | None = None) -> LongLinkMetadata:
        """Provide a changed valid release at the metadata transport boundary.

        Returns:
            Metadata for the candidate image digest with an empty endpoint catalog.

        """
        return LongLinkMetadata(image=Image("ghcr.io/longlink/dashboard@sha256:candidate"), permissions=Catalog(endpoints=[]))

    def fail_insert(_mapper: Mapper[Operation], connection: Connection, operation: Operation) -> None:
        """Fail only after the real queue INSERT and release snapshot flush.

        Raises:
            RuntimeError: After real queue and snapshot writes, to verify transaction rollback.

        """
        # Observe actual SQL persistence before interrupting the request transaction.
        assert connection.scalar(select(col(Revision.solution_id)).where(col(Revision.id) == operation.target_id)) == solution.id
        assert connection.scalar(select(col(Operation.id)).where(col(Operation.id) == operation.id)) == operation.id
        inserted_targets.append(operation.target_id)
        msg = "queue INSERT failed"
        raise RuntimeError(msg)

    monkeypatch.setattr(images, "required_metadata", metadata)
    event.listen(Operation, "after_insert", fail_insert)
    try:
        # Act
        async with AsyncClient(
            transport=ASGITransport(app=app, raise_app_exceptions=False),
            base_url="http://testserver",
            cookies=clients[0].cookies,
            headers=clients[0].headers,
        ) as client:
            response = await client.post(
                f"/api/v1/solutions/{solution.id}/update",
                # Bind the patch to the revision read before the concurrent write.
                json={"expected_revision_id": str(solution.desired_revision_id), "envs": {"NEW": "new-value"}},
            )
    finally:
        # Restore the narrow late-write seam even if the request fails unexpectedly.
        event.remove(Operation, "after_insert", fail_insert)

    # Assert
    assert response.status_code == HTTPStatus.INTERNAL_SERVER_ERROR
    assert response.json() == {"detail": "An unexpected error occurred. Please try again later."}
    assert len(inserted_targets) == 1
    assert inserted_targets[0] not in previous_revisions
    async with session_scope() as session:
        current = await session.get(Solution, solution.id, options=(selectinload(attr(Solution.desired_revision)),))
        assert current is not None
        assert current.desired_revision_id == solution.desired_revision_id

        # A failed late write preserves the previously desired environment.
        assert current.desired_revision.envs == {"KEEP": "private-value"}
        result = await session.scalars(select(col(Revision.id)).where(col(Revision.solution_id) == solution.id))

        # A rejected command leaves the set of immutable revisions unchanged.
        assert set(result.all()) == previous_revisions
    await assert_no_new_operations(previous_operations)


async def test_environment_patch_validates_merged_limits(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Apply limits to preserved plus new values and permit explicit removals."""
    # Arrange
    organization = await create_organization(users[0])
    envs = {f"KEY_{index}": "value" for index in range(100)}
    solution = await create_solution(organization, envs=envs)
    image = Image("ghcr.io/longlink/dashboard@sha256:next")

    async def metadata(_image: Image, _connection: object | None = None) -> LongLinkMetadata:
        """Provide a valid release without additional required variables.

        Returns:
            The requested image metadata with no extra required environment values.

        """
        return LongLinkMetadata(image=image, permissions=Catalog(endpoints=[]))

    monkeypatch.setattr(images, "required_metadata", metadata)
    url = f"/api/v1/solutions/{solution.id}/update"
    previous_operations = await fetch_operations()

    # Act
    response = await clients[0].post(url, json={"envs": {"NEW": "secret"}})

    # Assert
    assert response.status_code == HTTPStatus.UNPROCESSABLE_ENTITY
    assert response.json() == {"detail": "Solution environment contains too many variables"}
    async with session_scope() as session:
        current = await session.get(Solution, solution.id, options=(selectinload(attr(Solution.desired_revision)),))
        assert current is not None
        assert current.desired_revision_id == solution.desired_revision_id
        assert current.desired_revision.envs == envs
        assert await session.scalar(select(func.count()).select_from(Revision).where(col(Revision.solution_id) == solution.id)) == 1
    await assert_no_new_operations(previous_operations)

    # Verify explicit removal permits the otherwise rejected addition.
    assert (await clients[0].post(url, json={"envs": {"NEW": "", "KEY_0": None}})).status_code == HTTPStatus.NO_CONTENT
    async with session_scope() as session:
        current = await session.get(Solution, solution.id, options=(selectinload(attr(Solution.desired_revision)),))
        assert current is not None
        assert current.desired_revision.envs == {name: value for name, value in envs.items() if name != "KEY_0"} | {"NEW": ""}

    # Individually valid patches must also respect the byte limit after merging retained values.
    large_envs = {f"KEY_{index}": "x" * 32768 for index in range(15)}
    large = await create_solution(organization, name="large", envs=large_envs)
    previous_operations = await fetch_operations()

    # Act
    response = await clients[0].post(f"/api/v1/solutions/{large.id}/update", json={"envs": {"NEW": "x" * 32768}})

    # Assert
    assert response.status_code == HTTPStatus.UNPROCESSABLE_ENTITY
    assert response.json() == {"detail": "Solution environment is too large"}
    async with session_scope() as session:
        current = await session.get(Solution, large.id, options=(selectinload(attr(Solution.desired_revision)),))
        assert current is not None
        assert current.desired_revision_id == large.desired_revision_id
        assert current.desired_revision.envs == large_envs
        assert await session.scalar(select(func.count()).select_from(Revision).where(col(Revision.solution_id) == large.id)) == 1
    await assert_no_new_operations(previous_operations)


async def test_simultaneous_source_updates_create_only_one_revision(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Serialize competing source updates on SQLite, including their preserved values."""
    # Arrange
    organization = await create_organization(users[0])
    solution = await create_solution(organization, envs={"KEEP": "private-value"})
    barrier = asyncio.Barrier(2)

    async def metadata(_image: Image, _connection: object | None = None) -> LongLinkMetadata:
        """Let both commands inspect before either reacquires a command lock.

        Returns:
            Metadata for the shared new image digest after both inspections reach the barrier.

        """
        await asyncio.wait_for(barrier.wait(), timeout=5)
        return LongLinkMetadata(image=Image("ghcr.io/longlink/dashboard@sha256:new"), permissions=Catalog(endpoints=[]))

    monkeypatch.setattr(images, "required_metadata", metadata)
    url = f"/api/v1/solutions/{solution.id}/update"

    # Act
    responses = await asyncio.gather(
        clients[0].post(url, json={"envs": {"LEFT": "left"}}),
        clients[0].post(url, json={"envs": {"RIGHT": "right"}}),
    )

    # Assert
    assert sorted(response.status_code for response in responses) == [HTTPStatus.NO_CONTENT, HTTPStatus.CONFLICT]
    winning_patch = {"LEFT": "left"} if responses[0].status_code == HTTPStatus.NO_CONTENT else {"RIGHT": "right"}
    expected_envs = {"KEEP": "private-value", **winning_patch}

    # Verify the successful request's complete snapshot was persisted.
    async with session_scope() as session:
        current = await session.get(Solution, solution.id, options=(selectinload(attr(Solution.desired_revision)),))
        assert current is not None
        assert current.desired_revision.envs == expected_envs
        result = await session.scalars(select(col(Revision.id)).where(col(Revision.solution_id) == solution.id))
        assert sorted(result.all()) == sorted([solution.desired_revision_id, current.desired_revision_id])


@pytest.mark.integration
async def test_local_registry_release_roundtrip(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """Exercise the real local registry without changing its tag or any development Platform state.

    Raises:
        HTTPException: If anonymous inspection fails with a status other than the expected authentication denial.

    """
    # All Platform mutations use the isolated test database; registry requests are read-only.
    source = Image("localhost:15000/sample:latest")
    try:
        metadata = await images.required_metadata(source)
    except HTTPException as exc:
        # Only absence is expected when probing a deleted Solution.
        if exc.status_code != HTTPStatus.NOT_FOUND:
            raise
        pytest.skip("Local sample registry image is unavailable")
    if metadata.permissions is None:
        pytest.skip("Rebuild the local sample image with build-time permission metadata")
    organization = await create_organization(users[0])
    envs = {item.name: "integration-value" for item in metadata.environments}
    response = await clients[0].post(
        # Exercise creation with the metadata inspected from the local registry image.
        f"/api/v1/organizations/{organization.id}/solutions",
        json={"name": "Local sample", "image": source, "envs": envs},
    )
    assert response.status_code == HTTPStatus.NO_CONTENT
    listing = await clients[0].get(f"/api/v1/organizations/{organization.id}/solutions")
    assert listing.status_code == HTTPStatus.OK
    assert listing.json()[0]["deployment_pending"]
    solution_id = UUID(listing.json()[0]["id"])

    # Inspect the created sample through its public update-check endpoint.
    url = f"/api/v1/solutions/{solution_id}/update"
    check = await clients[0].get(url)
    assert check.status_code == HTTPStatus.OK

    # Update checks retain the resolved immutable image without legacy availability fields.
    assert check.json()["current_image"] == check.json()["metadata"]["image"] == metadata.image
    assert {"source", "image", "available"}.isdisjoint(check.json())
    assert "integration-value" not in check.text
    assert (await clients[0].post(url, json={})).status_code == HTTPStatus.NO_CONTENT
    assert (await clients[0].post(url, json={"envs": {"EXTRA": "replacement"}})).status_code == HTTPStatus.NO_CONTENT
    async with session_scope() as session:
        current = await session.get(Solution, solution_id)
        assert current is not None

        # Verify the local registry's resolved digest reached the persisted release snapshot.
        revision = await session.get(Revision, current.desired_revision_id)
        assert revision is not None
        assert revision.image == metadata.image
        assert revision.envs == {**envs, "EXTRA": "replacement"}
