import pytest
import asyncio
import secrets
from http import HTTPStatus
from uuid import UUID, uuid4
from httpx2 import AsyncClient
from aiohttp import ClientError
from factories import create_compute, fetch_operations, create_organization
from sqlalchemy import select
from unittest.mock import AsyncMock
from tests.conftest import CONTROLLER_CREDENTIALS
from src.database.session import session_scope
from src.database.models.users import User
from src.database.models.computes import ComputeRegistry
from kubernetes.aio.client.exceptions import ApiException


@pytest.mark.parametrize(("method", "payload"), [("GET", None), ("POST", {})])
async def test_platform_user_cannot_access_administrator_computes(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    method: str,
    payload: dict[str, object] | None,
) -> None:
    """Reject Compute registry reads and creation before payload validation."""
    # Act
    response = await clients[1].request(method, "/api/v1/computes", json=payload)

    # Assert
    assert response.status_code == HTTPStatus.FORBIDDEN
    assert response.json() == {"detail": "Permission required"}


async def test_platform_user_cannot_delete_compute_registry(clients: tuple[AsyncClient, AsyncClient, AsyncClient]) -> None:
    """Reject registry deletion without modifying the registered backend."""
    # Arrange
    compute = await create_compute()

    # Act
    response = await clients[1].delete(f"/api/v1/computes/{compute.id}")
    list_response = await clients[0].get("/api/v1/computes")

    # Assert
    assert response.status_code == HTTPStatus.FORBIDDEN
    assert response.json() == {"detail": "Permission required"}
    assert list_response.status_code == HTTPStatus.OK
    assert str(compute.id) in {item["id"] for item in list_response.json()["items"]}


async def test_compute_list_returns_ordered_page_and_total(clients: tuple[AsyncClient, AsyncClient, AsyncClient]) -> None:
    """Return an ordered registry page without credentials."""
    # Arrange
    expected_item = {
        "gateway_url": "https://gateway.example:443",
        "database_storage_class": "local-path",
        "storage_endpoint": "https://storage.example:443",
    }
    beta = ComputeRegistry(
        name="Beta Registry",
        cluster_uid="beta-cluster",
        kubeconfig={"apiVersion": "v1", "clusters": []},
        storage_access_key="controller",
        storage_secret_key=secrets.token_urlsafe(32),
        gateway_url=expected_item["gateway_url"],
        storage_endpoint=expected_item["storage_endpoint"],
        database_storage_class=expected_item["database_storage_class"],
    )

    # Insert a second registry to exercise response ordering and filtering.
    alpha = ComputeRegistry(
        name="Alpha Registry",
        cluster_uid="alpha-cluster",
        kubeconfig={"apiVersion": "v1", "clusters": []},
        storage_access_key="controller",
        storage_secret_key=secrets.token_urlsafe(32),
        gateway_url=expected_item["gateway_url"],
        storage_endpoint=expected_item["storage_endpoint"],
        database_storage_class=expected_item["database_storage_class"],
    )
    async with session_scope() as session:
        # Persist fixtures out of display order to exercise the API's ordering.
        session.add_all([beta, alpha])
        await session.commit()
    beta_id = str(beta.id)

    # Act
    response = await clients[0].get("/api/v1/computes?page=2&page_size=1")

    # Assert
    assert response.status_code == HTTPStatus.OK
    assert response.json() == {"items": [{"id": beta_id, "name": "Beta Registry"} | expected_item], "total": 2}


@pytest.mark.usefixtures("compute_runtime")
async def test_compute_registry_creation_redacts_credentials_and_rejects_duplicate_name(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
) -> None:
    """Persist an inline-verified Compute without credentials in responses or queued work."""
    # Arrange
    payload = {
        "name": "Ephemeral Compute",
        "storage_endpoint": "https://storage.example",
        "gateway_url": "https://gateway.example",
        "kubeconfig": {
            "clusters": [{"name": "cluster", "cluster": {}}],
            "contexts": [{"name": "context", "context": {"cluster": "cluster", "user": "user"}}],
            "current-context": "context",
            "users": [{"name": "user", "user": {"token": "compute-credential-must-not-leak"}}],
        },
    }

    # Act
    create_response = await clients[0].post("/api/v1/computes", json=payload)
    created = create_response.json()

    # Assert
    assert create_response.status_code == HTTPStatus.CREATED
    assert created["name"] == payload["name"]
    assert created["database_storage_class"] == "local-path"
    assert "kubeconfig" not in created
    assert "compute-credential-must-not-leak" not in create_response.text
    async with session_scope() as session:
        registry = await session.get(ComputeRegistry, UUID(created["id"]))
    assert registry is not None
    assert registry.cluster_uid

    # Verified gateway and storage trust material must survive persistence.
    assert registry.gateway_certificate == "gateway-certificate"
    assert registry.storage_certificate == "storage-certificate"
    assert registry.storage_access_key == CONTROLLER_CREDENTIALS.access_key
    assert registry.storage_secret_key == CONTROLLER_CREDENTIALS.secret_key
    assert await fetch_operations() == []

    # Reject a duplicate after checking the successful registration's persisted outcome.
    duplicate_response = await clients[0].post("/api/v1/computes", json=payload)
    assert duplicate_response.status_code == HTTPStatus.CONFLICT
    assert duplicate_response.json() == {"detail": "Compute registry already exists"}


@pytest.mark.usefixtures("compute_runtime")
async def test_create_rejects_duplicate_compute_clusters(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Translate duplicate physical clusters into the stable HTTP conflict."""

    # Arrange a single physical cluster behind differently named registrations.
    def cluster_uid(_cluster: object) -> str:
        """Return the same physical cluster identity for each registration.

        Returns:
            The fixed cluster-uid identity shared by both registration attempts.

        """
        return "cluster-uid"

    monkeypatch.setattr("src.kubernetes.client.cluster_uid", AsyncMock(side_effect=cluster_uid))
    payload = {
        "name": "Duplicate Compute",
        "kubeconfig": {
            "apiVersion": "v1",
            "clusters": [{"name": "cluster", "cluster": {"server": "https://kubernetes.example"}}],
            "contexts": [{"name": "context", "context": {"cluster": "cluster", "user": "user"}}],
            "current-context": "context",
            "users": [{"name": "user", "user": {"token": "secret"}}],
        },
        "gateway_url": "https://gateway.example:443",
        "storage_endpoint": "https://storage.example:443",
    }
    create_response = await clients[0].post("/api/v1/computes", json=payload)
    assert create_response.status_code == HTTPStatus.CREATED

    # Act and assert the physical identity conflicts even when the name differs.
    duplicate_response = await clients[0].post("/api/v1/computes", json=payload | {"name": "Cluster Alias"})
    assert duplicate_response.status_code == HTTPStatus.CONFLICT
    assert duplicate_response.json() == {"detail": "Compute registry already exists"}


async def test_compute_registry_delete_rejects_assigned_registry(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """Keep a Compute registry while an Organization references it."""
    # Arrange
    compute = await create_compute()
    await create_organization(users[0], compute=compute)
    registry_id = compute.id

    # Act
    response = await clients[0].delete(f"/api/v1/computes/{registry_id}")
    list_response = await clients[0].get("/api/v1/computes")

    # Assert
    assert response.status_code == HTTPStatus.CONFLICT
    assert response.json() == {"detail": "Compute registry is used by organizations"}
    assert list_response.status_code == HTTPStatus.OK
    assert str(registry_id) in {item["id"] for item in list_response.json()["items"]}


async def test_compute_registry_rejects_exec_authentication_before_constructing_kubernetes(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Reject executable kubeconfig credentials before any cluster access."""

    # Arrange
    def unexpected_kubernetes(*_args: object) -> object:
        """Reject cluster construction after invalid request validation.

        Raises:
            AssertionError: Always, because invalid requests must not construct a Kubernetes client.

        """
        msg = "Kubernetes must not be constructed"
        raise AssertionError(msg)

    monkeypatch.setattr("src.kubernetes.client.api", unexpected_kubernetes)
    payload = {
        "name": "Unsafe Compute",
        "gateway_url": "https://gateway.example",
        "storage_endpoint": "https://storage.example",
        "kubeconfig": {
            "clusters": [{"name": "cluster", "cluster": {}}],
            "contexts": [{"name": "context", "context": {"cluster": "cluster", "user": "user"}}],
            "current-context": "context",
            "users": [{"name": "user", "user": {"exec": {"apiVersion": "client.authentication.k8s.io/v1", "command": "untrusted"}}}],
        },
    }

    # Act
    response = await clients[0].post("/api/v1/computes", json=payload)

    # Assert
    assert response.status_code == HTTPStatus.UNPROCESSABLE_ENTITY
    assert response.json() == {"detail": "Invalid request. Please check your input and try again."}
    assert await fetch_operations() == []


COMPUTE_VERIFICATION_CASES = [
    pytest.param(
        "storage.Storage.controller_credentials",
        OSError("private-cluster-credential"),
        503,
        "Compute infrastructure is unavailable; verify endpoints, credentials, and certificates",
        id="discovery-unavailable",
    ),
    *(
        pytest.param(
            "client.cluster_uid",
            error("private-cluster-credential"),
            503,
            "Compute infrastructure is unavailable; verify endpoints, credentials, and certificates",
            id=f"cluster-identity-{error.__name__}",
        )
        for error in (ApiException, ClientError, TimeoutError, OSError)
    ),
    pytest.param(
        "client.cluster_uid",
        None,
        503,
        "Compute infrastructure is unavailable; verify endpoints, credentials, and certificates",
        id="overall-timeout",
    ),
    pytest.param(
        "gateway.verify",
        RuntimeError("infrastructure unavailable"),
        503,
        "Compute infrastructure is unavailable; verify endpoints, credentials, and certificates",
        id="gateway-verification-unavailable",
    ),
    pytest.param(
        "gateway.verify",
        ValueError("private-gateway-certificate"),
        503,
        "Compute infrastructure is unavailable; verify endpoints, credentials, and certificates",
        id="invalid-gateway-verification",
    ),
    pytest.param(
        "storage.Storage.verify",
        RuntimeError("infrastructure unavailable"),
        503,
        "Compute infrastructure is unavailable; verify endpoints, credentials, and certificates",
        id="storage-verification-unavailable",
    ),
    *(
        pytest.param(boundary, ValueError(detail), 422, detail, id=f"invalid-{boundary}")
        for boundary, detail in (
            ("storageclasses.resolve", "Compute cluster has multiple storage classes without a default"),
            ("storage.Storage.controller_credentials", "Compute storage controller credentials are unavailable"),
            ("tls.certificate", "Compute service certificate is invalid"),
        )
    ),
    *(
        pytest.param(boundary, TypeError(detail), 422, detail, id=f"invalid-type-{boundary}")
        for boundary, detail in (
            ("storage.Storage.controller_credentials", "Compute storage controller credentials are unavailable"),
            ("tls.certificate", "Compute service certificate is invalid"),
        )
    ),
]


@pytest.fixture
def failed_compute_verification(
    monkeypatch: pytest.MonkeyPatch,
    verification_boundary: str,
    error: Exception | None,
) -> None:
    """Fail or stall the selected external Compute verification boundary."""

    async def failed_verification(*_args: object, **_kwargs: object) -> None:
        """Report inline verification failure."""
        if error is not None:
            raise error

        # Let the overall deadline expire while cluster discovery remains blocked.
        discovery = asyncio.Event()
        await discovery.wait()

    monkeypatch.setattr(f"src.kubernetes.{verification_boundary}", failed_verification)
    if error is None:
        monkeypatch.setattr("src.operations.computes.VERIFICATION_TIMEOUT", 0)


@pytest.mark.parametrize(("verification_boundary", "error", "status_code", "detail"), COMPUTE_VERIFICATION_CASES)
@pytest.mark.usefixtures("compute_runtime", "failed_compute_verification")
async def test_compute_registry_creation_rejects_failed_inline_verification(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    status_code: int,
    detail: str,
) -> None:
    """Translate inline verification failures without persistence or queued work."""
    # Arrange
    name = "Unready Compute"
    payload = {
        "name": name,
        "gateway_url": "https://gateway.example",
        "storage_endpoint": "https://storage.example",
        "kubeconfig": {
            "clusters": [{"name": "cluster", "cluster": {}}],
            "contexts": [{"name": "context", "context": {"cluster": "cluster", "user": "user"}}],
            "current-context": "context",
            # Keep the kubeconfig structurally valid so the intended boundary is exercised.
            "users": [{"name": "user", "user": {}}],
        },
    }

    # Act
    response = await clients[0].post("/api/v1/computes", json=payload)

    # Assert
    assert response.status_code == status_code
    assert response.json() == {"detail": detail}
    assert await fetch_operations() == []
    async with session_scope() as session:
        registries = await session.scalars(select(ComputeRegistry))
        assert registries.all() == []


async def test_compute_registry_deletes_unused_registration(clients: tuple[AsyncClient, AsyncClient, AsyncClient]) -> None:
    """Remove a Compute registration without changing its cluster."""
    # Arrange
    compute = await create_compute()

    # Act
    response = await clients[0].delete(f"/api/v1/computes/{compute.id}")
    list_response = await clients[0].get("/api/v1/computes")

    # Assert
    assert response.status_code == HTTPStatus.NO_CONTENT
    assert list_response.status_code == HTTPStatus.OK
    assert str(compute.id) not in {item["id"] for item in list_response.json()["items"]}


async def test_compute_registry_deletion_rejects_unknown_registry(clients: tuple[AsyncClient, AsyncClient, AsyncClient]) -> None:
    """Return the Compute-specific error when deleting an unknown registration."""
    # Arrange
    registry_id = uuid4()

    # Act
    response = await clients[0].delete(f"/api/v1/computes/{registry_id}")

    # Assert
    assert response.status_code == HTTPStatus.NOT_FOUND
    assert response.json() == {"detail": "Compute registry not found"}
