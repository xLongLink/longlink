import pytest
import asyncio
from uuid import UUID, uuid4
from types import SimpleNamespace
from datetime import UTC, datetime
from src.utils import templates
from unittest.mock import AsyncMock, MagicMock, create_autospec
from src.kubernetes import solutions
from tests.conftest import async_items, kubernetes_client
from collections.abc import AsyncIterable
from importlib.resources import files
from kubernetes.aio.watch import Watch
from kubernetes.aio.client import CoreV1Api
from src.database.models.solutions import Revision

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
def listed_jobs(monkeypatch: pytest.MonkeyPatch) -> list[solutions.Job]:
    """Supply real migration Jobs at the Kubernetes listing boundary.

    Returns:
        The mutable Job list consumed by the patched Kubernetes listing.

    """
    jobs: list[solutions.Job] = []

    monkeypatch.setattr(solutions.Job, "list", MagicMock(return_value=async_items(jobs)))
    return jobs


@pytest.fixture
def listed_pods(monkeypatch: pytest.MonkeyPatch) -> list[solutions.Pod]:
    """Supply real Pod observations at the Kubernetes listing boundary.

    Returns:
        The mutable Pod list consumed by the patched Kubernetes listing.

    """
    pods: list[solutions.Pod] = []

    monkeypatch.setattr(solutions.Pod, "list", MagicMock(return_value=async_items(pods)))
    return pods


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


@pytest.mark.usefixtures("listed_jobs")
async def test_solution_apply_stops_after_failed_migration_job(monkeypatch: pytest.MonkeyPatch) -> None:
    """Reject a failed migration even when Kubernetes also reports completion."""
    # Arrange
    applied: list[str] = []

    def refresh(job: solutions.Job) -> None:
        """Supply the failed status returned by Kubernetes."""
        job.raw["status"] = {"conditions": [{"type": "Complete", "status": "True"}, {"type": "Failed", "status": "True"}]}

    def apply(resource: solutions.Manifest) -> None:
        """Record the resources accepted by Kubernetes."""
        applied.append(str(resource.raw.get("kind", "Secret")))

    monkeypatch.setattr(solutions.Job, "refresh", create_autospec(solutions.Job.refresh, side_effect=refresh))
    monkeypatch.setattr(solutions.Manifest, "apply", create_autospec(solutions.Manifest.apply, side_effect=apply))

    # Act and assert
    with pytest.raises(RuntimeError, match=r"Solution migration Job .* failed"):
        await solutions.apply(
            kubernetes_client(),
            ORGANIZATION_ID,
            release(UUID(int=1), deployed=False),
            {},
            cpu_millicores=500,
        )

    # A failed migration must prevent application Service publication.
    assert applied == ["Secret", "Job"]


@pytest.fixture
def interrupted_pods(monkeypatch: pytest.MonkeyPatch, listed_pods: list[solutions.Pod]) -> list[solutions.Pod]:
    """Keep a migration Pod running through a watch disconnect.

    Returns:
        The live Pods still blocking deployment.

    """
    metadata = {"name": "interrupted-pod", "namespace": COMPUTE_NAMESPACE, "resourceVersion": "1"}
    pod = solutions.Pod({"metadata": metadata, "status": {"phase": "Running"}}, api=MagicMock())
    listed_pods.append(pod)
    events = iter(["MODIFIED", "DELETED"])

    def stream(*_args: object, **_kwargs: object) -> AsyncIterable[dict[str, object]]:
        """Report one event per connection.

        Returns:
            The last observed Pod state before the watch closes.

        """
        event = next(events)
        if event == "DELETED":
            listed_pods.remove(pod)
        return async_items([{"type": event, "raw_object": pod.raw}])

    monkeypatch.setattr(Watch, "stream", stream)
    monkeypatch.setattr(solutions, "asyncio", SimpleNamespace(timeout=asyncio.timeout, sleep=AsyncMock()))
    return listed_pods


@pytest.mark.parametrize("migrate", [True, False])
@pytest.mark.parametrize("cpu_millicores", [250, 500])
async def test_solution_apply_waits_for_deployment_and_route_readiness(
    monkeypatch: pytest.MonkeyPatch,
    listed_jobs: list[solutions.Job],
    interrupted_pods: list[solutions.Pod],
    *,
    migrate: bool,
    cpu_millicores: int,
) -> None:
    """Stop interrupted migrations, isolate secrets, and skip migrations on rollback."""
    # Arrange
    applied: list[str] = []
    pod_templates: list[dict[str, object]] = []

    client = kubernetes_client()
    interrupted = solutions.Job({"metadata": {"name": "interrupted"}, "status": {}}, api=client)
    listed_jobs.append(interrupted)

    def patch(job: solutions.Job, patch: dict[str, object]) -> None:
        """Suspend the old migration before applying any new workload."""
        assert job is interrupted
        assert patch == {"spec": {"suspend": True}}
        applied.append("suspend")

    def refresh_job(job: solutions.Job) -> None:
        """Acknowledge suspension or completion of the selected migration Job."""
        if job is interrupted:
            applied.append("suspended")
            job.raw["status"] = {"conditions": [{"type": "Suspended", "status": "True"}]}
        else:
            assert migrate
            job.raw["status"] = {"conditions": [{"type": "Complete", "status": "True"}]}

    def refresh_service(service: solutions.Manifest) -> None:
        """Supply ready controller status for the committed manifest."""
        service.metadata["generation"] = 1
        service.raw["status"] = {
            "observedGeneration": 1,
            "latestCreatedRevisionName": "revision",
            "latestReadyRevisionName": "revision",
            "conditions": [{"type": "Ready", "status": "True"}],
        }

    def apply(resource: solutions.Manifest) -> None:
        """Record the resources accepted by Kubernetes."""
        assert not interrupted_pods
        applied.append(str(resource.raw.get("kind", "Secret")))
        if resource.raw.get("apiVersion") == "serving.knative.dev/v1":
            spec = resource.raw["spec"]
            assert isinstance(spec, dict)
            pod_templates.append(spec["template"])
            assert spec["template"]["spec"]["containers"][0]["envFrom"] == [{"secretRef": {"name": f"revision-{revision_id}"}}]
        if resource.raw.get("kind") in {"Job", "Service"}:
            resources = resource.raw["spec"]["template"]["spec"]["containers"][0]["resources"]
            assert resources["limits"]["cpu"] == f"{cpu_millicores}m"
            assert resources["requests"]["cpu"] == "100m"

    monkeypatch.setattr(solutions.Job, "patch", create_autospec(solutions.Job.patch, side_effect=patch))
    monkeypatch.setattr(solutions.Job, "refresh", create_autospec(solutions.Job.refresh, side_effect=refresh_job))

    # Observe controller state while keeping manifest application local to this test.
    monkeypatch.setattr(
        solutions.KnativeServiceResource,
        "refresh",
        create_autospec(solutions.KnativeServiceResource.refresh, side_effect=refresh_service),
    )
    monkeypatch.setattr(solutions.Manifest, "apply", create_autospec(solutions.Manifest.apply, side_effect=apply))

    # Act
    for revision_id in (UUID(int=1), UUID(int=2)):
        await solutions.apply(
            client,
            ORGANIZATION_ID,
            release(revision_id, deployed=not migrate),
            {},
            cpu_millicores=cpu_millicores,
        )

    # Assert
    assert applied == ["suspend", "suspended", "Secret", *(["Job"] if migrate else []), "Service"] * 2
    assert pod_templates[0] != pod_templates[1]


@pytest.mark.usefixtures("listed_jobs")
async def test_solution_apply_reports_quota_admission_failure(monkeypatch: pytest.MonkeyPatch) -> None:
    """Stop rollout polling when Kubernetes rejects Pods for exceeding quota."""

    # Arrange
    def refresh(resource: solutions.Manifest) -> None:
        """Supply the quota admission failure returned by Kubernetes."""
        resource.metadata["generation"] = 1
        resource.raw["status"] = {
            "conditions": [{"type": "Ready", "status": "False", "reason": "RevisionFailed", "message": "exceeded quota: solution Pods"}],
        }

    async def apply(_resource: solutions.Manifest) -> None:
        """Accept a resource without contacting Kubernetes."""

    monkeypatch.setattr(
        solutions.KnativeServiceResource,
        "refresh",
        create_autospec(solutions.KnativeServiceResource.refresh, side_effect=refresh),
    )
    monkeypatch.setattr(solutions.Manifest, "apply", apply)

    # Act and assert
    with pytest.raises(RuntimeError, match="capacity exhausted"):
        async with asyncio.timeout(1):
            await solutions.apply(
                kubernetes_client(),
                ORGANIZATION_ID,
                release(UUID(int=1), deployed=True),
                {},
                cpu_millicores=500,
            )


@pytest.mark.usefixtures("listed_jobs")
async def test_solution_apply_reports_disappeared_deployment(monkeypatch: pytest.MonkeyPatch) -> None:
    """Stop rollout polling when the Knative Solution Service disappears."""

    # Arrange
    async def apply(_resource: solutions.Manifest) -> None:
        """Accept a resource without contacting Kubernetes."""

    monkeypatch.setattr(
        solutions.KnativeServiceResource,
        "refresh",
        AsyncMock(side_effect=solutions.NotFoundError(solutions.ApiException(status=404))),
    )
    monkeypatch.setattr(solutions.Manifest, "apply", apply)

    # Act and assert
    with pytest.raises(RuntimeError, match="Knative Solution Service disappeared during rollout"):
        await solutions.apply(
            kubernetes_client(),
            ORGANIZATION_ID,
            release(UUID(int=1), deployed=True),
            {},
            cpu_millicores=500,
        )


@pytest.mark.usefixtures("listed_jobs")
async def test_solution_apply_waits_for_route_after_deployment_readiness(monkeypatch: pytest.MonkeyPatch) -> None:
    """Retry rollout polling until Knative reports the current revision ready."""
    # Arrange
    sleeps: list[float] = []

    rollout_states = iter(
        [
            None,
            {},
            {
                "status": {
                    "observedGeneration": 1,
                    "latestCreatedRevisionName": "new-revision",
                    "latestReadyRevisionName": "old-revision",
                    "conditions": [{"type": "Ready", "status": "True"}],
                },
            },
            {
                "status": {
                    "observedGeneration": 1,
                    "latestCreatedRevisionName": "new-revision",
                    "latestReadyRevisionName": "new-revision",
                    "conditions": [{"type": "Ready", "status": "True"}],
                },
            },
        ],
    )

    def refresh(resource: solutions.Manifest) -> None:
        """Supply successive controller observations.

        Raises:
            TimeoutError: On the first refresh, before rollout progress is available.

        """
        state = next(rollout_states)
        if state is None:
            raise TimeoutError
        resource.metadata["generation"] = 1
        resource.raw.update(state)

    async def apply(_resource: solutions.Manifest) -> None:
        """Accept a resource without contacting Kubernetes."""

    class Clock:
        """Replace only the rollout module's clock without mutating asyncio."""

        @staticmethod
        async def sleep(delay: float) -> None:
            """Record polling without delaying the test."""
            sleeps.append(delay)

    monkeypatch.setattr(
        solutions.KnativeServiceResource,
        "refresh",
        create_autospec(solutions.KnativeServiceResource.refresh, side_effect=refresh),
    )
    monkeypatch.setattr(solutions.Manifest, "apply", apply)
    monkeypatch.setattr(solutions, "asyncio", Clock)

    # Act
    await solutions.apply(
        kubernetes_client(),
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
    listed_pods: list[solutions.Pod],
    pod_output: tuple[str, str, str],
    container: str | None,
    expected: list[str],
) -> None:
    """Return recent Pod output with the component-specific log options and context."""
    # Arrange
    phase, component, line = pod_output
    client = MagicMock()
    if component == "solution":
        listed_pods.append(
            solutions.Pod(
                {"metadata": {"labels": {"longlink.io/component": "migration"}, "name": "previous"}, "status": {"phase": "Failed"}},
                api=client,
            ),
        )
    pod = solutions.Pod(
        {
            "metadata": {"labels": {"longlink.io/component": component}, "name": "migration-123", "namespace": COMPUTE_NAMESPACE},
            "status": {"phase": phase},
        },
        api=client,
    )
    listed_pods.append(pod)

    logs = AsyncMock(return_value=f"{line}\n")
    monkeypatch.setattr(CoreV1Api, "read_namespaced_pod_log", logs)

    # Act
    output = await solutions.logs(client, ORGANIZATION_ID, UUID("00000000-0000-4000-8000-000000000001"))

    # Assert
    assert output == expected
    logs.assert_awaited_once_with(pod.name, COMPUTE_NAMESPACE, container=container, tail_lines=200)


async def test_solution_logs_reports_completed_migration_when_solution_pod_is_unavailable(listed_pods: list[solutions.Pod]) -> None:
    """Return migration context when the Solution Pod has not started."""
    # Arrange
    client = kubernetes_client()
    pod = solutions.Pod(
        {"metadata": {"labels": {"longlink.io/component": "migration"}, "name": "migration-123"}, "status": {"phase": "Succeeded"}},
        api=client,
    )
    listed_pods.append(pod)

    # Act
    logs = await solutions.logs(client, ORGANIZATION_ID, UUID("00000000-0000-4000-8000-000000000001"))

    # Assert
    assert logs == ["Migration Pod migration-123 is Succeeded; Solution Pod unavailable"]


@pytest.mark.parametrize("phase", [None, "Succeeded"], ids=["no-pod", "terminal-solution-pod"])
async def test_solution_logs_reports_unavailable_without_usable_pods(listed_pods: list[solutions.Pod], phase: str | None) -> None:
    """Report unavailable logs when no running or failed migration Pod exists."""
    # Arrange
    client = kubernetes_client()
    if phase is not None:
        pod = solutions.Pod({"metadata": {"labels": {"longlink.io/component": "solution"}}, "status": {"phase": phase}}, api=client)
        listed_pods.append(pod)

    # Act and assert
    with pytest.raises(RuntimeError, match="Solution logs unavailable"):
        await solutions.logs(client, ORGANIZATION_ID, UUID("00000000-0000-4000-8000-000000000001"))


async def test_solution_logs_translates_kubernetes_api_errors(monkeypatch: pytest.MonkeyPatch) -> None:
    """Hide Kubernetes transport errors behind the Solution logs contract."""

    # Arrange
    class PodResource:
        """Fail while listing Solution Pods."""

        @classmethod
        async def list(cls, **_kwargs: object) -> AsyncIterable["PodResource"]:
            """Raise the Kubernetes API failure.

            Yields:
                A Pod only on the unreachable path after the simulated API failure.

            Raises:
                TimeoutError: Always, to model Kubernetes listing timeout.

            """
            msg = "connection failed"
            raise TimeoutError(msg)
            yield cls()

    monkeypatch.setattr(solutions, "Pod", PodResource)

    # Act and assert
    with pytest.raises(RuntimeError, match="Solution logs unavailable") as error:
        await solutions.logs(kubernetes_client(), ORGANIZATION_ID, UUID("00000000-0000-4000-8000-000000000001"))
    assert isinstance(error.value.__cause__, TimeoutError)


async def test_solution_delete_removes_resources_before_waiting_for_pods(monkeypatch: pytest.MonkeyPatch) -> None:
    """Delete Solution resources once and wait for non-terminal Pods to exit."""
    # Arrange
    deleted: list[str] = []
    sleeps: list[float] = []
    pod_phases = iter(["Running", "Failed"])

    def list_resources(
        resource_type: type[solutions.Manifest],
        *,
        api: solutions.DynamicClient,
        namespace: str,
        **selectors: object,
    ) -> AsyncIterable[solutions.Manifest]:
        """Yield real Solution resources until their deletion requests.

        Returns:
            Each matching resource not yet removed by the recorded deletion requests.

        """
        assert namespace == COMPUTE_NAMESPACE
        if resource_type is solutions.KnativeServiceResource:
            assert selectors == {"field_selector": "metadata.name=solution-00000000-0000-4000-8000-000000000001"}

        manifest = resource_type({"metadata": {"name": "retained"}}, api=api)
        return async_items([] if manifest.resource.kind in deleted else [manifest])

    def delete(manifest: solutions.Manifest) -> None:
        """Record the resource cleanup request."""
        deleted.append(str(manifest.resource.kind))

    def list_pods(*, api: solutions.DynamicClient, **_kwargs: object) -> AsyncIterable[solutions.Pod]:
        """Yield a running Pod followed by a terminal Pod.

        Returns:
            The configured Pod observation for the current cleanup poll.

        """
        return async_items([solutions.Pod({"status": {"phase": next(pod_phases)}}, api=api)])

    class Clock:
        """Replace only the deletion module's clock without mutating asyncio."""

        @staticmethod
        async def sleep(delay: float) -> None:
            """Record polling without delaying the test."""
            sleeps.append(delay)
            await asyncio.sleep(0)

    monkeypatch.setattr(solutions.Namespace, "exists", AsyncMock(return_value=True))
    monkeypatch.setattr(solutions.KnativeServiceResource, "list", classmethod(list_resources))
    monkeypatch.setattr(solutions.Job, "list", classmethod(list_resources))
    monkeypatch.setattr(solutions.Secret, "list", classmethod(list_resources))
    monkeypatch.setattr(
        solutions.KnativeServiceResource,
        "delete",
        create_autospec(solutions.KnativeServiceResource.delete, side_effect=delete),
    )
    monkeypatch.setattr(solutions.Job, "delete", create_autospec(solutions.Job.delete, side_effect=delete))
    monkeypatch.setattr(solutions.Secret, "delete", create_autospec(solutions.Secret.delete, side_effect=delete))
    monkeypatch.setattr(solutions.Pod, "list", list_pods)
    monkeypatch.setattr(solutions, "asyncio", Clock)

    # Act
    async with asyncio.timeout(5):
        await solutions.delete(kubernetes_client(), ORGANIZATION_ID, UUID("00000000-0000-4000-8000-000000000001"))

    # Assert
    assert deleted == ["Service", "Job", "Secret"]
    assert sleeps == [5, 5]


async def test_solution_delete_skips_cleanup_when_namespace_is_absent(monkeypatch: pytest.MonkeyPatch) -> None:
    """Stop before looking up Solution resources in a deleted Namespace."""

    # Arrange
    def list_resources(**_kwargs: object) -> AsyncIterable[solutions.Manifest]:
        """Reject resource inspection after Namespace deletion.

        Raises:
            AssertionError: Always, because cleanup must not inspect resources after namespace deletion.

        """
        msg = "Solution resources must not be inspected after namespace deletion"
        raise AssertionError(msg)

    monkeypatch.setattr(solutions.Namespace, "exists", AsyncMock(return_value=False))
    monkeypatch.setattr(solutions.KnativeServiceResource, "list", list_resources)

    # Act
    await solutions.delete(kubernetes_client(), ORGANIZATION_ID, UUID("00000000-0000-4000-8000-000000000001"))


async def test_solution_delete_does_not_repeat_deletions_for_terminating_resources(monkeypatch: pytest.MonkeyPatch) -> None:
    """Wait for Kubernetes to finish resources that already have deletion timestamps."""
    # Arrange
    deleted: list[str] = []
    sleeps: list[float] = []
    namespace_states = iter([True, False])

    def list_resources(
        resource_type: type[solutions.Manifest],
        *,
        api: solutions.DynamicClient,
        **_kwargs: object,
    ) -> AsyncIterable[solutions.Manifest]:
        """Keep real terminating resources visible during the cleanup poll.

        Returns:
            The terminating resources still visible to Kubernetes.

        """
        return async_items([resource_type({"metadata": {"name": "terminating", "deletionTimestamp": "2026-08-24T00:00:00Z"}}, api=api)])

    def delete(manifest: solutions.Manifest) -> None:
        """Record an invalid duplicate deletion request."""
        deleted.append(str(manifest.resource.kind))

    class Clock:
        """Replace only the deletion module's clock without mutating asyncio."""

        @staticmethod
        async def sleep(delay: float) -> None:
            """Record the cleanup retry without waiting."""
            sleeps.append(delay)

    monkeypatch.setattr(solutions.Namespace, "exists", AsyncMock(side_effect=namespace_states))
    monkeypatch.setattr(solutions.KnativeServiceResource, "list", classmethod(list_resources))
    monkeypatch.setattr(solutions.Job, "list", classmethod(list_resources))
    monkeypatch.setattr(solutions.Secret, "list", classmethod(list_resources))
    monkeypatch.setattr(
        solutions.KnativeServiceResource,
        "delete",
        create_autospec(solutions.KnativeServiceResource.delete, side_effect=delete),
    )
    monkeypatch.setattr(solutions.Job, "delete", create_autospec(solutions.Job.delete, side_effect=delete))
    monkeypatch.setattr(solutions.Secret, "delete", create_autospec(solutions.Secret.delete, side_effect=delete))
    monkeypatch.setattr(solutions, "asyncio", Clock)

    # Act
    await solutions.delete(kubernetes_client(), ORGANIZATION_ID, UUID("00000000-0000-4000-8000-000000000001"))

    # Assert
    assert deleted == []
    assert sleeps == [5]
