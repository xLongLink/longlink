import pytest
from kr8s import NotFoundError
from uuid import uuid4
from types import SimpleNamespace
from conftest import kubernetes_client
from contextlib import asynccontextmanager
from kr8s.asyncio import Api
from unittest.mock import AsyncMock
from src.kubernetes import databases
from collections.abc import AsyncGenerator
from kr8s.asyncio.objects import APIObject
from sqlalchemy.ext.asyncio import AsyncConnection
from src.database.models.organizations import Organization

pytestmark = pytest.mark.no_db


@pytest.mark.parametrize(
    ("phase", "terminating", "clients", "expected"),
    [
        ("Running", False, False, False),
        ("Pending", False, False, False),
        ("Running", True, False, False),
        ("Succeeded", False, True, False),
        ("Failed", False, False, True),
        (None, False, True, False),
        (None, False, False, True),
    ],
)
async def test_idle_requires_no_live_compute_or_postgres_clients(
    monkeypatch: pytest.MonkeyPatch,
    phase: str | None,
    *,
    terminating: bool,
    clients: bool,
    expected: bool,
) -> None:
    """Protect autonomous work and direct SQL clients before admitting database shutdown."""
    # Arrange
    organization = Organization(name="idle", compute_id=uuid4())
    sql = AsyncMock(spec=AsyncConnection)
    sql.execute.return_value = SimpleNamespace(scalar_one=lambda: clients)
    opened = False

    async def pods(**kwargs: object) -> AsyncGenerator[SimpleNamespace]:
        """Expose the Organization's external compute workload.

        Yields:
            The configured Pod phase and optional deletion timestamp.

        """
        assert kwargs["namespace"] == f"longlink-compute-{organization.id.hex}"
        if phase is not None:
            yield SimpleNamespace(
                raw={"metadata": {"deletionTimestamp": "2026-12-07T00:00:00Z"} if terminating else {}, "status": {"phase": phase}},
            )

    @asynccontextmanager
    async def sql_connection(_database: str) -> AsyncGenerator[AsyncMock]:
        """Supply the external PostgreSQL query boundary.

        Yields:
            The SQL mock used to inspect client activity.

        """
        yield sql

    @asynccontextmanager
    async def connection(_organization: Organization, _api: Api) -> AsyncGenerator[SimpleNamespace]:
        """Record whether eligibility opens a PostgreSQL tunnel.

        Yields:
            The database adapter exposing the controlled SQL connection.

        """
        nonlocal opened
        opened = True
        yield SimpleNamespace(connection=sql_connection)

    monkeypatch.setattr(databases.Pod, "list", pods)
    monkeypatch.setattr(databases, "connection", connection)

    # Act
    result = await databases.idle(kubernetes_client(), organization)

    # Assert
    assert result is expected
    assert opened is (phase in {None, "Succeeded", "Failed"})
    if not opened:
        sql.execute.assert_not_awaited()


@pytest.mark.parametrize("managed", [True, False])
async def test_wake_only_removes_owned_sleep(monkeypatch: pytest.MonkeyPatch, *, managed: bool) -> None:
    """Leave manual hibernation intact and fence managed writes with resourceVersion."""
    # Arrange
    mutations: list[object] = []

    async def refresh(resource: APIObject) -> None:
        """Expose a previously stopped cluster with unrelated annotations."""
        resource.raw["metadata"] = {
            "resourceVersion": "12",
            "annotations": {
                "cnpg.io/hibernation": "on",
                "longlink.io/hibernation": "managed" if managed else "operator",
                "example.com/retained": "yes",
            },
        }

    async def patch(_resource: APIObject, payload: object, **kwargs: object) -> None:
        """Capture annotation-only JSON mutations."""
        assert kwargs["type"] == "json"
        mutations.append(payload)

    monkeypatch.setattr(databases.ClusterResource, "refresh", refresh)
    monkeypatch.setattr(databases.ClusterResource, "patch", patch)

    # Act
    if managed:
        await databases.wake(kubernetes_client(), uuid4())
    else:
        with pytest.raises(RuntimeError, match="manually hibernated"):
            await databases.wake(kubernetes_client(), uuid4())

    # Assert
    assert mutations == (
        [
            [
                {"op": "test", "path": "/metadata/resourceVersion", "value": "12"},
                {"op": "add", "path": "/metadata/annotations", "value": {"example.com/retained": "yes"}},
            ],
        ]
        if managed
        else []
    )


async def test_database_certificate_reads_cnpg_ca_in_database_namespace(monkeypatch: pytest.MonkeyPatch) -> None:
    """Do not use a gateway certificate or a different tenant's database CA."""
    # Arrange
    organization = uuid4()
    observed: list[tuple[str, str, str]] = []

    async def certificate(_client: Api, namespace: str, name: str, *, entry: str) -> str:
        """Capture the external trust lookup coordinates.

        Returns:
            The fixed database CA marker after recording the requested Secret.

        """
        observed.append((namespace, name, entry))
        return "database-ca-pem"

    monkeypatch.setattr(databases.tls, "certificate", certificate)

    # Act
    result = await databases.certificate(kubernetes_client(), organization)

    # Assert
    assert result == "database-ca-pem"
    assert observed == [(f"longlink-database-{organization.hex}", "database-ca", "ca.crt")]


async def test_database_provisioning_applies_exact_allocations(monkeypatch: pytest.MonkeyPatch) -> None:
    """Keep decimal storage bytes and the database compute share exact."""
    # Arrange
    applied: list[APIObject] = []

    async def apply(resource: APIObject) -> None:
        """Record Kubernetes manifests without contacting a cluster."""
        applied.append(resource)

    monkeypatch.setattr(databases.utils, "apply", apply)

    async def refresh(_resource: APIObject) -> None:
        """Represent first provisioning without an existing CNPG cluster.

        Raises:
            NotFoundError: Always, to represent an absent CNPG Cluster.

        """
        msg = "missing"
        raise NotFoundError(msg)

    monkeypatch.setattr(databases.ClusterResource, "refresh", refresh)

    # Act
    await databases.apply(
        kubernetes_client(),
        uuid4(),
        "password",
        "standard",
        storage_bytes=1_000_000_000,
        cpu_millicores=250,
        ram_bytes=1024**3,
    )

    # Assert
    cluster = next(resource for resource in applied if resource.kind == "Cluster")
    assert cluster.spec["storage"]["size"] == "1000000000"
    assert cluster.spec["resources"] == {
        "requests": {"cpu": "50m", "memory": "268435456"},
        "limits": {"cpu": "250m", "memory": "1073741824"},
    }


async def test_database_resize_rejects_shrink_before_mutation(monkeypatch: pytest.MonkeyPatch) -> None:
    """Never lower a PVC size or alter quotas when the requested disk is smaller."""
    # Arrange
    mutations: list[object] = []

    async def refresh(resource: APIObject) -> None:
        """Expose the existing binary-sized disk from an older deployment."""
        resource.raw["spec"] = {"storage": {"size": "1Gi"}}

    async def patch(_resource: APIObject, payload: object) -> None:
        """Record unexpected external mutations."""
        mutations.append(payload)

    monkeypatch.setattr(databases.ClusterResource, "refresh", refresh)
    monkeypatch.setattr(databases.ClusterResource, "patch", patch)
    monkeypatch.setattr(databases.ResourceQuota, "patch", patch)

    # Act
    with pytest.raises(ValueError, match="cannot be reduced"):
        await databases.resize(kubernetes_client(), uuid4(), storage_bytes=1_000_000_000, cpu_millicores=500, ram_bytes=500_000_000)

    # Assert
    assert mutations == []


async def test_database_reprovisioning_cannot_bypass_disk_shrink_preflight(monkeypatch: pytest.MonkeyPatch) -> None:
    """A creating Organization with an existing cluster must not rerun bootstrap manifests."""
    # Arrange
    mutations: list[object] = []

    async def refresh(resource: APIObject) -> None:
        """Expose an existing database even though its Organization is creating."""
        resource.raw["spec"] = {"storage": {"size": "2Gi"}}

    async def apply(resource: APIObject) -> None:
        """Record unexpected bootstrap mutations."""
        mutations.append(resource.raw)

    monkeypatch.setattr(databases.ClusterResource, "refresh", refresh)
    monkeypatch.setattr(databases.utils, "apply", apply)

    # Act
    with pytest.raises(ValueError, match="cannot be reduced"):
        await databases.apply(
            kubernetes_client(),
            uuid4(),
            "password",
            "standard",
            storage_bytes=1_000_000_000,
            cpu_millicores=500,
            ram_bytes=500_000_000,
        )

    # Assert
    assert mutations == []


async def test_database_resize_updates_live_compute_and_storage(monkeypatch: pytest.MonkeyPatch) -> None:
    """Expand disk and replace compute resources without rewriting database credentials."""
    # Arrange
    mutations: list[tuple[str, object]] = []

    async def refresh(resource: APIObject) -> None:
        """Expose the live database allocation."""
        resource.raw["spec"] = {"storage": {"size": "1000000000"}}

    async def patch(resource: APIObject, payload: object) -> None:
        """Record quota and cluster updates in order."""
        mutations.append((resource.kind, payload))

    monkeypatch.setattr(databases.ClusterResource, "refresh", refresh)
    monkeypatch.setattr(databases.ClusterResource, "patch", patch)
    monkeypatch.setattr(databases.ResourceQuota, "patch", patch)

    # Act
    await databases.resize(kubernetes_client(), uuid4(), storage_bytes=2_000_000_000, cpu_millicores=750, ram_bytes=750_000_000)

    # Assert
    assert [kind for kind, _payload in mutations] == ["ResourceQuota", "Cluster"]
    assert mutations[1][1] == {
        "spec": {
            "storage": {"size": "2000000000"},
            "resources": {"requests": {"cpu": "50m", "memory": "268435456"}, "limits": {"cpu": "750m", "memory": "750000000"}},
        },
    }
