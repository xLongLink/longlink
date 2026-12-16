import pytest
from uuid import UUID
from unittest.mock import AsyncMock, MagicMock, create_autospec
from src.kubernetes import utils as kubernetes_utils
from src.kubernetes import organizations
from tests.conftest import async_items, kubernetes_client
from collections.abc import AsyncIterable

pytestmark = pytest.mark.usefixtures("no_live_pods")


@pytest.fixture
def no_live_pods(monkeypatch: pytest.MonkeyPatch) -> None:
    """Default cluster-boundary tests to a namespace without running applications."""
    monkeypatch.setattr(organizations.Pod, "list", MagicMock(return_value=async_items(())))


async def test_organization_apply_creates_namespace_boundary_resources(monkeypatch: pytest.MonkeyPatch) -> None:
    """Apply the Namespace and network policy for one Organization."""
    # Arrange
    applied: list[organizations.Namespace | organizations.NetworkPolicy | organizations.ResourceQuota] = []

    monkeypatch.setattr(organizations.utils, "apply", AsyncMock(side_effect=applied.append))

    def refresh(resource: organizations.ResourceQuota) -> None:
        """Supply the current quota usage reported by Kubernetes."""
        resource.raw = {
            "metadata": resource.metadata,
            "spec": {"hard": {"limits.cpu": "2"}},
            "status": {"used": {"limits.cpu": "250m", "limits.memory": "128Mi"}},
        }

    monkeypatch.setattr(organizations.ResourceQuota, "refresh", create_autospec(organizations.ResourceQuota.refresh, side_effect=refresh))

    # Act
    await organizations.apply(
        kubernetes_client(),
        UUID("00000000-0000-4000-8000-000000000001"),
        cpu_millicores=750,
        ram_bytes=1_000_000_000,
    )

    # Assert
    assert [manifest.resource.kind for manifest in applied] == ["Namespace", "ResourceQuota", "NetworkPolicy"]
    assert applied[0].raw["metadata"] == {
        "name": "longlink-compute-00000000000040008000000000000001",
        "labels": {"pod-security.kubernetes.io/enforce": "restricted"},
    }
    assert "status" not in applied[1].raw
    assert applied[1].raw["spec"]["hard"]["limits.cpu"] == "1650m"
    assert applied[1].raw["spec"]["hard"]["limits.memory"] == "1536870912"
    assert applied[1].raw["spec"]["hard"]["pods"] == "2"
    metadata = applied[2].raw["metadata"]
    assert isinstance(metadata, dict)
    assert metadata["namespace"] == "longlink-compute-00000000000040008000000000000001"
    spec = applied[2].raw["spec"]
    assert isinstance(spec, dict)
    assert spec["egress"][0]["ports"] == [{"protocol": "TCP", "port": 8443}]


async def test_organization_rejects_remainder_below_live_application_usage(monkeypatch: pytest.MonkeyPatch) -> None:
    """Do not report a successful shrink while old Pods exceed the remainder."""
    # Arrange
    applied: list[str] = []

    def apply(manifest: organizations.Namespace) -> None:
        """Record boundary mutations."""
        applied.append(manifest.resource.kind)

    def refresh(resource: organizations.ResourceQuota) -> None:
        """Expose existing app allocations."""
        resource.raw["status"] = {"used": {"limits.cpu": "2", "limits.memory": "500M"}}

    monkeypatch.setattr(organizations.utils, "apply", AsyncMock(side_effect=apply))
    monkeypatch.setattr(organizations.ResourceQuota, "refresh", create_autospec(organizations.ResourceQuota.refresh, side_effect=refresh))

    # Act
    with pytest.raises(ValueError, match="below admitted"):
        await organizations.apply(kubernetes_client(), UUID(int=1), cpu_millicores=500, ram_bytes=1_000_000_000)

    # Assert
    assert applied == ["Namespace"]


async def test_quota_rejects_older_revision_with_unbounded_sidecar(monkeypatch: pytest.MonkeyPatch) -> None:
    """Never grandfather an unbounded sidecar when adding a namespace quota."""
    # Arrange
    applied: list[str] = []

    def apply(manifest: organizations.Namespace) -> None:
        """Record Kubernetes changes."""
        applied.append(manifest.resource.kind)

    def pods(**_kwargs: object) -> AsyncIterable[organizations.Pod]:
        """Expose an existing Pod whose injected sidecar lacks limits.

        Returns:
            The old revision Pod with an unbounded queue-proxy sidecar.

        """
        return async_items(
            [
                organizations.Pod(
                    {
                        "metadata": {"name": "old-revision"},
                        "spec": {
                            "containers": [
                                {
                                    "name": "solution",
                                    "resources": {
                                        "requests": {"cpu": "100m", "memory": "128Mi"},
                                        "limits": {"cpu": "500m", "memory": "256Mi"},
                                    },
                                },
                                {"name": "queue-proxy", "resources": {"requests": {"cpu": "25m", "memory": "64Mi"}}},
                            ],
                        },
                    },
                    api=kubernetes_client(),
                ),
            ],
        )

    monkeypatch.setattr(organizations.utils, "apply", AsyncMock(side_effect=apply))
    monkeypatch.setattr(organizations.Pod, "list", pods)

    # Act
    with pytest.raises(ValueError, match="sidecars must declare"):
        await organizations.apply(kubernetes_client(), UUID(int=1), cpu_millicores=1000, ram_bytes=1_000_000_000)

    # Assert
    assert applied == ["Namespace"]


@pytest.mark.parametrize(
    ("revisions", "rejected"),
    [pytest.param(2, False, id="rollout-overlap"), pytest.param(3, True, id="excess-revision")],
)
async def test_quota_counts_overlapping_revisions_and_queue_proxies(
    monkeypatch: pytest.MonkeyPatch,
    revisions: int,
    *,
    rejected: bool,
) -> None:
    """Admit one free-tier rollout overlap, but reject additional revision Pods."""
    # Arrange
    applied: list[str] = []

    def apply(manifest: organizations.Namespace) -> None:
        """Record Kubernetes changes."""
        applied.append(manifest.resource.kind)

    def pods(**_kwargs: object) -> AsyncIterable[organizations.Pod]:
        """Expose bounded old and new Knative revision Pods.

        Returns:
            Each running revision Pod with bounded application and sidecar resources.

        """
        api = kubernetes_client()
        return async_items(
            organizations.Pod(
                {
                    "metadata": {"name": f"revision-{index}"},
                    "status": {"phase": "Running"},
                    "spec": {
                        "containers": [
                            {
                                "name": "solution",
                                "resources": {"requests": {"cpu": "100m", "memory": "128Mi"}, "limits": {"cpu": "250m", "memory": "256Mi"}},
                            },
                            {
                                "name": "queue-proxy",
                                "resources": {"requests": {"cpu": "25m", "memory": "64Mi"}, "limits": {"cpu": "200m", "memory": "128Mi"}},
                            },
                        ],
                    },
                },
                api=api,
            )
            for index in range(revisions)
        )

    monkeypatch.setattr(organizations.utils, "apply", AsyncMock(side_effect=apply))
    monkeypatch.setattr(organizations.Pod, "list", pods)

    def refresh(resource: organizations.ResourceQuota) -> None:
        """Represent a quota controller with no additional raced admissions."""
        resource.raw["status"] = {"used": {}}

    monkeypatch.setattr(organizations.ResourceQuota, "refresh", create_autospec(organizations.ResourceQuota.refresh, side_effect=refresh))

    # Act
    if rejected:
        with pytest.raises(ValueError, match="below admitted"):
            await organizations.apply(kubernetes_client(), UUID(int=1), cpu_millicores=250, ram_bytes=256 * 1024**2)
    else:
        await organizations.apply(kubernetes_client(), UUID(int=1), cpu_millicores=250, ram_bytes=256 * 1024**2)

    # Assert
    assert applied == (["Namespace"] if rejected else ["Namespace", "ResourceQuota", "NetworkPolicy"])


@pytest.mark.parametrize("phase", ["Running", "Succeeded", "Failed"])
@pytest.mark.parametrize("extra", ["init", "overhead"])
async def test_quota_counts_init_peak_and_overhead_only_for_live_pods(
    monkeypatch: pytest.MonkeyPatch,
    phase: str,
    extra: str,
) -> None:
    """Reject live Pods whose init peak or overhead exceeds the requested namespace quota."""
    # Arrange
    applied: list[str] = []
    bounds = {"requests": {"cpu": "100m", "memory": "64Mi"}, "limits": {"cpu": "100m", "memory": "64Mi"}}
    spec: dict[str, object] = {"containers": [{"name": "solution", "resources": bounds}]}
    if extra == "init":
        spec["initContainers"] = [{"name": "setup", "resources": {"limits": {"cpu": "10"}}}]
    else:
        spec["overhead"] = {"cpu": "10"}

    def pods(**_kwargs: object) -> AsyncIterable[organizations.Pod]:
        """Expose the admitted Pod at the Kubernetes boundary.

        Returns:
            One Pod with resource-intensive startup or runtime overhead.

        """
        return async_items(
            [
                organizations.Pod(
                    {"metadata": {"name": "solution"}, "spec": spec, "status": {"phase": phase}},
                    api=kubernetes_client(),
                ),
            ],
        )

    def apply(manifest: organizations.Namespace) -> None:
        """Record namespace and quota writes."""
        applied.append(manifest.resource.kind)

    def refresh(resource: organizations.ResourceQuota) -> None:
        """Report no additional quota-controller admissions."""
        resource.raw["status"] = {"used": {}}

    monkeypatch.setattr(organizations.Pod, "list", pods)
    monkeypatch.setattr(organizations.utils, "apply", AsyncMock(side_effect=apply))
    monkeypatch.setattr(organizations.ResourceQuota, "refresh", create_autospec(organizations.ResourceQuota.refresh, side_effect=refresh))

    # Act
    if phase == "Running":
        with pytest.raises(ValueError, match="below admitted"):
            await organizations.apply(kubernetes_client(), UUID(int=1), cpu_millicores=1000, ram_bytes=1024**3)
    else:
        await organizations.apply(kubernetes_client(), UUID(int=1), cpu_millicores=1000, ram_bytes=1024**3)

    # Assert
    assert applied == (["Namespace"] if phase == "Running" else ["Namespace", "ResourceQuota", "NetworkPolicy"])


async def test_delete_namespace_waits_for_termination(monkeypatch: pytest.MonkeyPatch) -> None:
    """Delete an Organization Namespace once and wait until it is absent."""
    # Arrange
    deleted: list[str] = []
    observations = iter([True, False])

    def delete(resource: kubernetes_utils.Namespace) -> None:
        """Record the Namespace receiving the deletion request."""
        deleted.append(resource.name)

    def exists(resource: kubernetes_utils.Namespace) -> bool:
        """Observe termination before the namespace disappears.

        Returns:
            The next namespace observation.

        """
        assert resource.name == "longlink-compute-00000000000040008000000000000001"
        return next(observations)

    monkeypatch.setattr(kubernetes_utils.Namespace, "delete", create_autospec(kubernetes_utils.Namespace.delete, side_effect=delete))
    monkeypatch.setattr(kubernetes_utils.Namespace, "exists", create_autospec(kubernetes_utils.Namespace.exists, side_effect=exists))

    # Act
    client = kubernetes_client()
    await kubernetes_utils.delete_namespace(client, "longlink-compute-00000000000040008000000000000001")

    # Assert
    assert deleted == ["longlink-compute-00000000000040008000000000000001"]
    assert list(observations) == []
