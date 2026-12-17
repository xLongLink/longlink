import pytest
from uuid import uuid4
from types import SimpleNamespace
from typing import Any
from contextlib import asynccontextmanager
from unittest.mock import AsyncMock, create_autospec
from src.kubernetes import databases
from tests.conftest import kubernetes_client
from collections.abc import Iterator, AsyncGenerator
from kubernetes.aio.dynamic import DynamicClient
from sqlalchemy.ext.asyncio import AsyncConnection
from kubernetes.aio.client.exceptions import ApiException
from kubernetes.aio.dynamic.exceptions import NotFoundError
from src.database.models.organizations import Organization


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

    api = AsyncMock(spec=DynamicClient)
    metadata = {"deletionTimestamp": "2026-12-07T00:00:00Z"} if terminating else {}
    api.get.return_value = {"items": [] if phase is None else [{"metadata": metadata, "status": {"phase": phase}}]}

    @asynccontextmanager
    async def sql_connection(_database: str) -> AsyncGenerator[AsyncMock]:
        """Supply the external PostgreSQL query boundary.

        Yields:
            The SQL mock used to inspect client activity.

        """
        yield sql

    @asynccontextmanager
    async def connection(_organization: Organization, _api: DynamicClient) -> AsyncGenerator[SimpleNamespace]:
        """Record whether eligibility opens a PostgreSQL tunnel.

        Yields:
            The database adapter exposing the controlled SQL connection.

        """
        nonlocal opened
        opened = True
        yield SimpleNamespace(connection=sql_connection)

    monkeypatch.setattr(databases, "connection", connection)

    # Act
    result = await databases.idle(api, organization)

    # Assert
    assert api.get.await_args.kwargs["namespace"] == f"longlink-compute-{organization.id.hex}"
    assert result is expected
    assert opened is (phase in {None, "Succeeded", "Failed"})
    if not opened:
        sql.execute.assert_not_awaited()


async def test_wait_ready_waits_for_resized_postgres_container() -> None:
    """A ready Pod with the old allocation cannot acknowledge a resize."""
    # Arrange
    ready = [{"type": "Ready", "status": "True"}]
    cluster = {
        "metadata": {"name": "database"},
        "spec": {"instances": 1, "resources": {"limits": {"cpu": "1000m"}}},
        "status": {"readyInstances": 1, "conditions": ready},
    }
    observed_cpu = None

    def observations() -> Iterator[dict[str, Any]]:
        """Simulate a rolling resize.

        Yields:
            Cluster status and the current instance inventory.

        """
        nonlocal observed_cpu
        for cpu in ("500m", "1"):
            yield cluster
            observed_cpu = cpu
            pod = {
                "metadata": {},
                "status": {"phase": "Running", "conditions": ready},
                "spec": {"containers": [{"name": "postgres", "resources": {"limits": {"cpu": cpu}}}]},
            }
            yield {"items": [pod]}

    api = create_autospec(DynamicClient, instance=True)
    api.get = AsyncMock(side_effect=observations())

    # Act
    await databases.wait_ready(api, uuid4())

    # Assert
    assert observed_cpu == "1"


@pytest.mark.parametrize("managed", [True, False])
async def test_wake_only_removes_owned_sleep(*, managed: bool) -> None:
    """Leave manual hibernation intact and fence managed writes with resourceVersion."""
    # Arrange
    api = AsyncMock(spec=DynamicClient)
    organization_id = uuid4()
    api.get.return_value = {
        "metadata": {
            "name": "database",
            "namespace": f"longlink-database-{organization_id.hex}",
            "resourceVersion": "12",
            "annotations": {
                "cnpg.io/hibernation": "on",
                "longlink.io/hibernation": "managed" if managed else "operator",
                "example.com/retained": "yes",
            },
        },
    }

    # Act
    if managed:
        await databases.wake(api, organization_id)
    else:
        with pytest.raises(RuntimeError, match="manually hibernated"):
            await databases.wake(api, organization_id)

    # Assert
    if managed:
        assert api.patch.await_args.kwargs["content_type"] == "application/json-patch+json"
    assert [call.kwargs["body"] for call in api.patch.await_args_list] == (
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

    def certificate(_client: DynamicClient, namespace: str, name: str, *, entry: str) -> str:
        """Capture the external trust lookup coordinates.

        Returns:
            The fixed database CA marker after recording the requested Secret.

        """
        observed.append((namespace, name, entry))
        return "database-ca-pem"

    monkeypatch.setattr(databases.tls, "certificate", AsyncMock(side_effect=certificate))

    # Act
    result = await databases.certificate(kubernetes_client(), organization)

    # Assert
    assert result == "database-ca-pem"
    assert observed == [(f"longlink-database-{organization.hex}", "database-ca", "ca.crt")]


async def test_database_provisioning_applies_exact_allocations() -> None:
    """Keep decimal storage bytes and the database compute share exact."""
    # Arrange
    api = AsyncMock(spec=DynamicClient)
    api.get.side_effect = NotFoundError(ApiException(status=404))

    organization = Organization(
        name="bootstrap",
        compute_id=uuid4(),
        database_storage_bytes=1_000_000_000,
        database_cpu_millicores=250,
        database_ram_bytes=1024**3,
    )

    # Act
    await databases.apply(api, organization, "standard")

    # Assert
    cluster = next(call.kwargs["body"] for call in api.patch.await_args_list if call.args[0].kind == "Cluster")
    assert cluster["spec"]["storage"]["size"] == "1000000000"
    assert cluster["spec"]["resources"] == {
        "requests": {"cpu": "50m", "memory": "268435456"},
        "limits": {"cpu": "250m", "memory": "1073741824"},
    }


async def test_database_provisioning_does_not_bootstrap_after_denied_lookup() -> None:
    """A forbidden Cluster lookup must not trigger bootstrap writes."""
    # Arrange
    api = AsyncMock(spec=DynamicClient)
    denied = ApiException(status=403)
    api.get.side_effect = denied
    organization = Organization(
        name="existing",
        compute_id=uuid4(),
        database_storage_bytes=1_000_000_000,
        database_cpu_millicores=250,
        database_ram_bytes=1024**3,
    )

    # Act
    with pytest.raises(ApiException) as error:
        await databases.apply(api, organization, "standard")

    # Assert
    assert error.value is denied
    api.patch.assert_not_awaited()
    api.create.assert_not_awaited()


async def test_database_resize_rejects_shrink_before_mutation() -> None:
    """Never lower a PVC size or alter quotas when the requested disk is smaller."""
    # Arrange
    api = AsyncMock(spec=DynamicClient)
    api.get.return_value = {"spec": {"storage": {"size": "1Gi"}}}

    # Act
    with pytest.raises(ValueError, match="cannot be reduced"):
        await databases.resize(api, uuid4(), storage_bytes=1_000_000_000, cpu_millicores=500, ram_bytes=500_000_000)

    # Assert
    api.patch.assert_not_awaited()
    api.create.assert_not_awaited()


async def test_database_reprovisioning_cannot_bypass_disk_shrink_preflight() -> None:
    """A creating Organization with an existing cluster must not rerun bootstrap manifests."""
    # Arrange
    api = AsyncMock(spec=DynamicClient)
    api.get.return_value = {"spec": {"storage": {"size": "2Gi"}}}
    organization = Organization(name="shrink", compute_id=uuid4(), database_storage_bytes=1_000_000_000)

    # Act
    with pytest.raises(ValueError, match="cannot be reduced"):
        await databases.apply(api, organization, "standard")

    # Assert
    api.patch.assert_not_awaited()
    api.create.assert_not_awaited()


async def test_database_resize_updates_live_compute_and_storage() -> None:
    """Expand disk and replace compute resources without rewriting database credentials."""
    # Arrange
    api = AsyncMock(spec=DynamicClient)
    api.get.return_value = {"spec": {"storage": {"size": "1000000000"}}}

    # Act
    await databases.resize(api, uuid4(), storage_bytes=2_000_000_000, cpu_millicores=750, ram_bytes=750_000_000)

    # Assert
    assert [call.args[0].kind for call in api.patch.await_args_list] == ["ResourceQuota", "Cluster"]
    assert api.patch.await_args.kwargs["body"] == {
        "spec": {
            "storage": {"size": "2000000000"},
            "resources": {"requests": {"cpu": "50m", "memory": "268435456"}, "limits": {"cpu": "750m", "memory": "750000000"}},
        },
    }
