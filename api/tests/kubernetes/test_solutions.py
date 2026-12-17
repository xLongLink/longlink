import pytest
import asyncio
from uuid import UUID, uuid4
from types import SimpleNamespace
from datetime import UTC, datetime
from src.utils import templates
from unittest.mock import AsyncMock, MagicMock
from src.kubernetes import solutions
from collections.abc import AsyncIterable
from importlib.resources import files
from kubernetes.aio.watch import Watch
from kubernetes.aio.client import CoreV1Api
from kubernetes.aio.dynamic import DynamicClient
from src.database.models.solutions import Revision
from kubernetes.aio.dynamic.resource import Resource

ORGANIZATION_ID = UUID("00000000-0000-4000-8000-000000000002")
COMPUTE_NAMESPACE = "longlink-compute-00000000000040008000000000000002"


def release(revision_id: UUID, *, deployed: bool) -> Revision:
    """Build a release with a known migration history.

    Returns:
        A revision for the test Solution.

    """
    return Revision(
        id=revision_id,
        solution_id=UUID("00000000-0000-4000-8000-000000000001"),
        image="ghcr.io/longlink/dashboard:latest",
        envs={},
        deployed_at=datetime(2025, 1, 1, tzinfo=UTC) if deployed else None,
    )


@pytest.fixture
def api() -> AsyncMock:
    """Mock the dynamic client and its underlying transport.

    Returns:
        A cluster with no live workloads.

    """
    cluster = AsyncMock(spec=DynamicClient)
    cluster.client = MagicMock()
    cluster.get.return_value = {"items": []}
    return cluster


def test_solution_template_constrains_workloads() -> None:
    """Constrain Solution and migration architecture and temporary filesystems."""
    # Arrange
    migration, deployment = templates.readyml_list(
        files("src").joinpath(".static", "kubernetes", "solution.yml"),
        solution_id="solution",
        image='"ghcr.io/longlink/dashboard:latest"',
        cpu_millicores=250,
        cpu_request_millicores=solutions.SOLUTION_CPU_REQUEST_MILLICORES,
        namespace="acme",
        migration_id="solution-migration",
        secret_id=f"revision-{uuid4().hex}",
        pull_secrets="[]",
    )

    # Assert
    migration_spec = migration["spec"]
    assert isinstance(migration_spec, dict)
    assert "ttlSecondsAfterFinished" not in migration_spec
    for workload in (migration, deployment):
        workload_spec = workload["spec"]
        assert isinstance(workload_spec, dict)
        pod_template = workload_spec["template"]
        assert isinstance(pod_template, dict)
        pod_spec = pod_template["spec"]

        # Every rendered workload uses the supported runtime architecture.
        assert isinstance(pod_spec, dict)
        assert pod_spec["nodeSelector"] == {"kubernetes.io/os": "linux", "kubernetes.io/arch": "amd64"}
        containers = pod_spec["containers"]
        assert isinstance(containers, list)
        assert len(containers) == 1
        container = containers[0]
        assert isinstance(container, dict)
        resources = container["resources"]
        assert isinstance(resources, dict)

        # Inspect the actual workload's resource requests.
        requests = resources["requests"]
        assert isinstance(requests, dict)
        limits = resources["limits"]
        assert isinstance(limits, dict)

        assert requests["ephemeral-storage"] == "256Mi"
        assert limits["ephemeral-storage"] == "512Mi"
        assert container["volumeMounts"] == [{"name": "tmp", "mountPath": "/tmp"}]  # ruff: ignore[hardcoded-temp-file]
        assert pod_spec["volumes"] == [{"name": "tmp", "emptyDir": {"sizeLimit": "256Mi"}}]

        # Only the runtime is probed; database outages must not trigger liveness restarts.
        if workload is deployment:
            assert pod_template["metadata"]["annotations"]["autoscaling.knative.dev/min-scale"] == "0"
            assert container["startupProbe"] == {"httpGet": {"path": "/health", "port": 8000}, "periodSeconds": 1, "failureThreshold": 300}
            assert container["livenessProbe"] == {"httpGet": {"path": "/health", "port": 8000}, "periodSeconds": 10, "failureThreshold": 3}
            assert container["readinessProbe"] == {
                "httpGet": {"path": "/ready", "port": 8000},
                "timeoutSeconds": 5,
                "periodSeconds": 5,
                "failureThreshold": 3,
            }


async def test_solution_apply_stops_after_failed_migration_job(api: AsyncMock) -> None:
    """Reject a failed migration even when Kubernetes also reports completion."""
    # Arrange
    api.get.side_effect = [
        {"items": []},
        {"status": {"conditions": [{"type": "Complete", "status": "True"}, {"type": "Failed", "status": "True"}]}},
    ]

    # Act and assert
    with pytest.raises(RuntimeError, match=r"Solution migration Job .* failed"):
        await solutions.apply(
            api,
            ORGANIZATION_ID,
            release(UUID(int=1), deployed=False),
            {},
            cpu_millicores=500,
        )

    # A failed migration must prevent application Service publication.
    assert [call.args[0].kind for call in api.patch.await_args_list] == ["Secret", "Job"]


@pytest.fixture
def interrupted_pods(monkeypatch: pytest.MonkeyPatch) -> list[dict]:
    """Keep a migration Pod running through a watch disconnect.

    Returns:
        The live Pods still blocking deployment.

    """
    metadata = {"name": "interrupted-pod", "namespace": COMPUTE_NAMESPACE, "resourceVersion": "1"}
    pod = {"metadata": metadata, "status": {"phase": "Running"}}
    listed_pods = [pod]
    events = iter(["MODIFIED", "DELETED"])

    def stream(*_args: object, **_kwargs: object) -> AsyncIterable[dict[str, object]]:
        """Report one event per connection.

        Returns:
            The last observed Pod state before the watch closes.

        """
        event = next(events)
        if event == "DELETED":
            listed_pods.remove(pod)
        response = MagicMock()
        response.__aiter__.return_value = [{"type": event, "raw_object": pod}]
        return response

    monkeypatch.setattr(Watch, "stream", stream)
    monkeypatch.setattr(solutions, "asyncio", SimpleNamespace(timeout=asyncio.timeout, sleep=AsyncMock()))
    return listed_pods


@pytest.mark.parametrize("migrate", [True, False])
@pytest.mark.parametrize("cpu_millicores", [250, 500])
async def test_solution_apply_waits_for_deployment_and_route_readiness(
    api: AsyncMock,
    interrupted_pods: list[dict],
    *,
    migrate: bool,
    cpu_millicores: int,
) -> None:
    """Stop interrupted migrations, isolate secrets, and skip migrations on rollback."""
    # Arrange
    applied: list[str] = []
    pod_templates: list[dict[str, object]] = []

    def get(resource: Resource, *, name: str | None = None, **_kwargs: object) -> dict:
        """Observe migration and rollout state.

        Returns:
            The current workload or matching Pods.

        """
        if resource.kind == "Job":
            if name is None:
                return {"items": [{"metadata": {"name": "interrupted"}}]}
            if name == "interrupted":
                applied.append("suspended")
                return {"status": {"conditions": [{"type": "Suspended", "status": "True"}]}}
            assert migrate
            return {"status": {"conditions": [{"type": "Complete", "status": "True"}]}}
        if resource.kind == "Pod":
            return {"items": interrupted_pods}
        return {
            "metadata": {"generation": 1},
            "status": {
                "observedGeneration": 1,
                "latestCreatedRevisionName": "revision",
                "latestReadyRevisionName": "revision",
                "conditions": [{"type": "Ready", "status": "True"}],
            },
        }

    def patch(resource: Resource, *, body: dict, name: str | None = None, **_kwargs: object) -> None:
        """Record writes and reject deployment before migration termination."""
        if name == "interrupted":
            assert body == {"spec": {"suspend": True}}
            applied.append("suspend")
            return
        assert not interrupted_pods
        applied.append(str(resource.kind))
        if body.get("apiVersion") == "serving.knative.dev/v1":
            spec = body["spec"]
            assert isinstance(spec, dict)
            pod_templates.append(spec["template"])
            assert spec["template"]["spec"]["containers"][0]["envFrom"] == [{"secretRef": {"name": f"revision-{revision_id}"}}]
        if body.get("kind") in {"Job", "Service"}:
            resources = body["spec"]["template"]["spec"]["containers"][0]["resources"]
            assert resources["limits"]["cpu"] == f"{cpu_millicores}m"
            assert resources["requests"]["cpu"] == "100m"

    api.get.side_effect = get
    api.patch.side_effect = patch

    # Act
    for revision_id in (UUID(int=1), UUID(int=2)):
        await solutions.apply(
            api,
            ORGANIZATION_ID,
            release(revision_id, deployed=not migrate),
            {},
            cpu_millicores=cpu_millicores,
        )

    # Assert
    assert applied == ["suspend", "suspended", "Secret", *(["Job"] if migrate else []), "Service"] * 2
    assert pod_templates[0] != pod_templates[1]


async def test_solution_apply_reports_quota_admission_failure(api: AsyncMock) -> None:
    """Stop rollout polling when Kubernetes rejects Pods for exceeding quota."""
    # Arrange
    api.get.side_effect = [
        {"items": []},
        {
            "metadata": {"generation": 1},
            "status": {
                "conditions": [
                    {"type": "Ready", "status": "False", "reason": "RevisionFailed", "message": "exceeded quota: solution Pods"},
                ],
            },
        },
    ]

    # Act and assert
    with pytest.raises(RuntimeError, match="capacity exhausted"):
        async with asyncio.timeout(1):
            await solutions.apply(
                api,
                ORGANIZATION_ID,
                release(UUID(int=1), deployed=True),
                {},
                cpu_millicores=500,
            )


async def test_solution_apply_reports_disappeared_deployment(api: AsyncMock) -> None:
    """Stop rollout polling when the Knative Solution Service disappears."""
    # Arrange
    api.get.side_effect = [{"items": []}, solutions.NotFoundError(solutions.ApiException(status=404))]

    # Act and assert
    with pytest.raises(RuntimeError, match="Knative Solution Service disappeared during rollout"):
        await solutions.apply(
            api,
            ORGANIZATION_ID,
            release(UUID(int=1), deployed=True),
            {},
            cpu_millicores=500,
        )


async def test_solution_apply_waits_for_route_after_deployment_readiness(monkeypatch: pytest.MonkeyPatch, api: AsyncMock) -> None:
    """Retry rollout polling until Knative reports the current revision ready."""
    # Arrange
    sleeps: list[float] = []

    api.get.side_effect = [
        {"items": []},
        TimeoutError(),
        {"metadata": {"generation": 1}},
        {
            "metadata": {"generation": 1},
            "status": {
                "observedGeneration": 1,
                "latestCreatedRevisionName": "new-revision",
                "latestReadyRevisionName": "old-revision",
                "conditions": [{"type": "Ready", "status": "True"}],
            },
        },
        {
            "metadata": {"generation": 1},
            "status": {
                "observedGeneration": 1,
                "latestCreatedRevisionName": "new-revision",
                "latestReadyRevisionName": "new-revision",
                "conditions": [{"type": "Ready", "status": "True"}],
            },
        },
    ]

    class Clock:
        """Replace only the rollout module's clock without mutating asyncio."""

        @staticmethod
        async def sleep(delay: float) -> None:
            """Record polling without delaying the test."""
            sleeps.append(delay)

    monkeypatch.setattr(solutions, "asyncio", Clock)

    # Act
    await solutions.apply(
        api,
        ORGANIZATION_ID,
        release(UUID(int=1), deployed=True),
        {},
        cpu_millicores=500,
    )

    # Assert
    assert sleeps == [5, 5, 5]


@pytest.mark.parametrize(
    ("pod_output", "container", "expected"),
    [
        pytest.param(
            ("Failed", "migration", "migration failed"),
            None,
            # Failing migration diagnostics replace unavailable application logs.
            ["Migration Pod migration-123 failed:", "migration failed"],
            # When no application Pod exists, expose useful migration diagnostics.
            id="failed-migration",
        ),
        pytest.param(
            ("Running", "solution", "solution started"),
            "solution",
            ["solution started"],
            # Live application logs take precedence over retained migration output.
            id="running-solution",
        ),
    ],
)
async def test_solution_logs_returns_pod_output(
    *,
    monkeypatch: pytest.MonkeyPatch,
    api: AsyncMock,
    pod_output: tuple[str, str, str],
    container: str | None,
    expected: list[str],
) -> None:
    """Return recent Pod output with the component-specific log options and context."""
    # Arrange
    phase, component, line = pod_output
    listed_pods = []
    if component == "solution":
        listed_pods.append(
            {"metadata": {"labels": {"longlink.io/component": "migration"}, "name": "previous"}, "status": {"phase": "Failed"}},
        )
    pod = {
        "metadata": {"labels": {"longlink.io/component": component}, "name": "migration-123", "namespace": COMPUTE_NAMESPACE},
        "status": {"phase": phase},
    }
    listed_pods.append(pod)
    api.get.return_value = {"items": listed_pods}

    logs = AsyncMock(return_value=f"{line}\n")
    monkeypatch.setattr(CoreV1Api, "read_namespaced_pod_log", logs)

    # Act
    output = await solutions.logs(api, ORGANIZATION_ID, UUID("00000000-0000-4000-8000-000000000001"))

    # Assert
    assert output == expected
    logs.assert_awaited_once_with(pod["metadata"]["name"], COMPUTE_NAMESPACE, container=container, tail_lines=200)


async def test_solution_logs_reports_completed_migration_when_solution_pod_is_unavailable(api: AsyncMock) -> None:
    """Return migration context when the Solution Pod has not started."""
    # Arrange
    api.get.return_value = {
        "items": [
            {"metadata": {"labels": {"longlink.io/component": "migration"}, "name": "migration-123"}, "status": {"phase": "Succeeded"}},
        ],
    }

    # Act
    logs = await solutions.logs(api, ORGANIZATION_ID, UUID("00000000-0000-4000-8000-000000000001"))

    # Assert
    assert logs == ["Migration Pod migration-123 is Succeeded; Solution Pod unavailable"]


@pytest.mark.parametrize("phase", [None, "Succeeded"], ids=["no-pod", "terminal-solution-pod"])
async def test_solution_logs_reports_unavailable_without_usable_pods(api: AsyncMock, phase: str | None) -> None:
    """Report unavailable logs when no running or failed migration Pod exists."""
    # Arrange
    if phase is not None:
        api.get.return_value = {"items": [{"metadata": {"labels": {"longlink.io/component": "solution"}}, "status": {"phase": phase}}]}

    # Act and assert
    with pytest.raises(RuntimeError, match="Solution logs unavailable"):
        await solutions.logs(api, ORGANIZATION_ID, UUID("00000000-0000-4000-8000-000000000001"))


async def test_solution_logs_translates_kubernetes_api_errors(api: AsyncMock) -> None:
    """Hide Kubernetes transport errors behind the Solution logs contract."""
    # Arrange
    api.get.side_effect = TimeoutError

    # Act and assert
    with pytest.raises(RuntimeError, match="Solution logs unavailable") as error:
        await solutions.logs(api, ORGANIZATION_ID, UUID("00000000-0000-4000-8000-000000000001"))
    assert isinstance(error.value.__cause__, TimeoutError)


async def test_solution_delete_removes_resources_before_waiting_for_pods(monkeypatch: pytest.MonkeyPatch, api: AsyncMock) -> None:
    """Delete Solution resources once and wait for non-terminal Pods to exit."""
    # Arrange
    solution_id = UUID("00000000-0000-4000-8000-000000000001")
    sleeps: list[float] = []
    pod_phases = iter(["Running", "Failed"])

    def get(resource: Resource, **kwargs: object) -> dict:
        """Expose matching resources until deleted.

        Returns:
            The Namespace or the matching collection.

        """
        if resource.kind == "Namespace":
            assert kwargs["name"] == COMPUTE_NAMESPACE
            return {}
        assert kwargs["namespace"] == COMPUTE_NAMESPACE
        if resource.kind == "Service":
            assert kwargs["field_selector"] == f"metadata.name=solution-{solution_id}"
        else:
            assert kwargs["label_selector"] == f"longlink.io/solution-id={solution_id}"
        if resource.kind == "Pod":
            return {"items": [{"status": {"phase": next(pod_phases)}}]}
        deleted = [call.args[0] for call in api.delete.await_args_list]
        return {"items": [] if resource in deleted else [{"metadata": {"name": "retained"}}]}

    api.get.side_effect = get

    class Clock:
        """Replace only the deletion module's clock without mutating asyncio."""

        @staticmethod
        async def sleep(delay: float) -> None:
            """Record polling without delaying the test."""
            sleeps.append(delay)
            await asyncio.sleep(0)

    monkeypatch.setattr(solutions, "asyncio", Clock)

    # Act
    async with asyncio.timeout(5):
        await solutions.delete(api, ORGANIZATION_ID, solution_id)

    # Assert
    assert [call.args[0].kind for call in api.delete.await_args_list] == ["Service", "Job", "Secret"]
    assert all(call.kwargs["namespace"] == COMPUTE_NAMESPACE and call.kwargs["name"] == "retained" for call in api.delete.await_args_list)
    assert sleeps == [5, 5]


async def test_solution_delete_skips_cleanup_when_namespace_is_absent(api: AsyncMock) -> None:
    """Stop before looking up Solution resources in a deleted Namespace."""
    # Arrange
    api.get.side_effect = [solutions.NotFoundError(solutions.ApiException(status=404))]

    # Act
    await solutions.delete(api, ORGANIZATION_ID, UUID(int=1))

    # Assert
    api.delete.assert_not_awaited()


async def test_solution_delete_does_not_repeat_deletions_for_terminating_resources(monkeypatch: pytest.MonkeyPatch, api: AsyncMock) -> None:
    """Wait for Kubernetes to finish resources that already have deletion timestamps."""
    # Arrange
    sleeps: list[float] = []
    terminating = {"items": [{"metadata": {"name": "terminating", "deletionTimestamp": "2026-08-24T00:00:00Z"}}]}
    api.get.side_effect = [{}, terminating, terminating, terminating, solutions.NotFoundError(solutions.ApiException(status=404))]

    class Clock:
        """Replace only the deletion module's clock without mutating asyncio."""

        @staticmethod
        async def sleep(delay: float) -> None:
            """Record the cleanup retry without waiting."""
            sleeps.append(delay)

    monkeypatch.setattr(solutions, "asyncio", Clock)

    # Act
    await solutions.delete(api, ORGANIZATION_ID, UUID("00000000-0000-4000-8000-000000000001"))

    # Assert
    api.delete.assert_not_awaited()
    assert sleeps == [5]
