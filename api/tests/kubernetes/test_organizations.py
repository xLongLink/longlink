import pytest
from uuid import UUID
from unittest.mock import AsyncMock
from src.kubernetes import namespace, organizations
from kubernetes.aio.dynamic import DynamicClient
from kubernetes.aio.client.exceptions import ApiException
from kubernetes.aio.dynamic.exceptions import NotFoundError


async def test_organization_apply_creates_namespace_boundary_resources() -> None:
    """Apply the Namespace and network policy for one Organization."""
    # Arrange
    api = AsyncMock(spec=DynamicClient)
    api.get.side_effect = [
        {"items": []},
        {"spec": {"hard": {"limits.cpu": "2"}}, "status": {"used": {"limits.cpu": "250m", "limits.memory": "128Mi"}}},
    ]

    # Act
    await organizations.apply(
        api,
        UUID("00000000-0000-4000-8000-000000000001"),
        cpu_millicores=750,
        ram_bytes=1_000_000_000,
    )

    # Assert
    applied = [call.kwargs["body"] for call in api.patch.await_args_list]
    assert [item["kind"] for item in applied] == ["Namespace", "ResourceQuota", "NetworkPolicy"]
    assert applied[0]["metadata"] == {
        "name": "longlink-compute-00000000000040008000000000000001",
        "labels": {"pod-security.kubernetes.io/enforce": "restricted"},
    }
    assert "status" not in applied[1]
    assert applied[1]["spec"]["hard"]["limits.cpu"] == "1650m"
    assert applied[1]["spec"]["hard"]["limits.memory"] == "1536870912"
    assert applied[1]["spec"]["hard"]["pods"] == "2"
    metadata = applied[2]["metadata"]
    assert isinstance(metadata, dict)
    assert metadata["namespace"] == "longlink-compute-00000000000040008000000000000001"
    spec = applied[2]["spec"]
    assert isinstance(spec, dict)
    assert spec["egress"][0]["ports"] == [{"protocol": "TCP", "port": 8443}]


async def test_organization_rejects_remainder_below_live_application_usage() -> None:
    """Do not report a successful shrink while old Pods exceed the remainder."""
    # Arrange
    api = AsyncMock(spec=DynamicClient)
    api.get.side_effect = [{"items": []}, {"status": {"used": {"limits.cpu": "2", "limits.memory": "500M"}}}]

    # Act
    with pytest.raises(ValueError, match="below admitted"):
        await organizations.apply(api, UUID(int=1), cpu_millicores=500, ram_bytes=1_000_000_000)

    # Assert
    assert [call.args[0].kind for call in api.patch.await_args_list] == ["Namespace"]


async def test_quota_rejects_older_revision_with_unbounded_sidecar() -> None:
    """Never grandfather an unbounded sidecar when adding a namespace quota."""
    # Arrange
    api = AsyncMock(spec=DynamicClient)
    api.get.return_value = {
        "items": [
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
        ],
    }

    # Act
    with pytest.raises(ValueError, match="sidecars must declare"):
        await organizations.apply(api, UUID(int=1), cpu_millicores=1000, ram_bytes=1_000_000_000)

    # Assert
    assert [call.args[0].kind for call in api.patch.await_args_list] == ["Namespace"]


@pytest.mark.parametrize(
    ("revisions", "rejected"),
    [pytest.param(2, False, id="rollout-overlap"), pytest.param(3, True, id="excess-revision")],
)
async def test_quota_counts_overlapping_revisions_and_queue_proxies(
    revisions: int,
    *,
    rejected: bool,
) -> None:
    """Admit one free-tier rollout overlap, but reject additional revision Pods."""
    # Arrange
    api = AsyncMock(spec=DynamicClient)
    items = [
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
        }
        for index in range(revisions)
    ]
    api.get.side_effect = [{"items": items}, NotFoundError(ApiException(status=404))]

    # Act
    if rejected:
        with pytest.raises(ValueError, match="below admitted"):
            await organizations.apply(api, UUID(int=1), cpu_millicores=250, ram_bytes=256 * 1024**2)
    else:
        await organizations.apply(api, UUID(int=1), cpu_millicores=250, ram_bytes=256 * 1024**2)

    # Assert
    assert [call.args[0].kind for call in api.patch.await_args_list] == (
        ["Namespace"] if rejected else ["Namespace", "ResourceQuota", "NetworkPolicy"]
    )


@pytest.mark.parametrize("phase", ["Running", "Succeeded", "Failed"])
@pytest.mark.parametrize("extra", ["init", "overhead"])
async def test_quota_counts_init_peak_and_overhead_only_for_live_pods(
    phase: str,
    extra: str,
) -> None:
    """Reject live Pods whose init peak or overhead exceeds the requested namespace quota."""
    # Arrange
    api = AsyncMock(spec=DynamicClient)
    bounds = {"requests": {"cpu": "100m", "memory": "64Mi"}, "limits": {"cpu": "100m", "memory": "64Mi"}}
    spec: dict[str, object] = {"containers": [{"name": "solution", "resources": bounds}]}
    if extra == "init":
        spec["initContainers"] = [{"name": "setup", "resources": {"limits": {"cpu": "10"}}}]
    else:
        spec["overhead"] = {"cpu": "10"}

    api.get.side_effect = [
        {"items": [{"metadata": {"name": "solution"}, "spec": spec, "status": {"phase": phase}}]},
        {"status": {"used": {}}},
    ]

    # Act
    if phase == "Running":
        with pytest.raises(ValueError, match="below admitted"):
            await organizations.apply(api, UUID(int=1), cpu_millicores=1000, ram_bytes=1024**3)
    else:
        await organizations.apply(api, UUID(int=1), cpu_millicores=1000, ram_bytes=1024**3)

    # Assert
    assert [call.args[0].kind for call in api.patch.await_args_list] == (
        ["Namespace"] if phase == "Running" else ["Namespace", "ResourceQuota", "NetworkPolicy"]
    )


async def test_delete_namespace_waits_for_termination() -> None:
    """Delete an Organization Namespace once and wait until it is absent."""
    # Arrange
    name = "longlink-compute-00000000000040008000000000000001"
    client = AsyncMock()
    client.get.side_effect = [
        {"metadata": {"name": name}, "status": {"phase": "Terminating"}},
        NotFoundError(ApiException(status=404)),
    ]

    # Act
    await namespace.delete(client, name)

    # Assert
    client.delete.assert_awaited_once()
    assert client.delete.await_args.kwargs["name"] == name
    assert [request.kwargs["name"] for request in client.get.await_args_list] == [name, name]
