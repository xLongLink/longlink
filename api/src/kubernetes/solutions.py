import json
import aiohttp
import asyncio
from uuid import UUID
from typing import Any
from src.utils import templates
from kubernetes.aio import watch, client
from src.kubernetes import pods, namespace, resources
from collections.abc import Collection
from importlib.resources import files
from kubernetes.aio.dynamic import DynamicClient
from src.database.models.solutions import Revision
from kubernetes.aio.dynamic.resource import Resource
from kubernetes.aio.client.exceptions import ApiException
from kubernetes.aio.dynamic.exceptions import NotFoundError

SOLUTION_ID_LABEL = "longlink.io/solution-id"
SOLUTION_CPU_REQUEST_MILLICORES = 100
TERMINAL_JOB_CONDITIONS = frozenset({"Complete", "Failed"})
WATCH_SECONDS = 30


async def _wait_for_migration_pods(api: DynamicClient, namespace: str, job_name: str) -> None:
    """Recheck all migration Pods after termination or a dropped watch."""
    core = client.CoreV1Api(api.client)
    while pod := next(await pods.active(api, namespace, f"job-name={job_name}"), None):
        metadata = pod["metadata"]
        try:
            async with asyncio.timeout(WATCH_SECONDS), watch.Watch() as events:
                async for event in events.stream(
                    core.list_namespaced_pod,
                    namespace=namespace,
                    field_selector=f"metadata.name={metadata['name']}",
                    resource_version=metadata["resourceVersion"],
                    timeout_seconds=WATCH_SECONDS,
                ):
                    if event["type"] == "DELETED" or event["raw_object"].get("status", {}).get("phase") in pods.TERMINAL_PHASES:
                        break
                else:
                    await asyncio.sleep(1)
        except TimeoutError:
            continue
        except (ApiException, aiohttp.ClientError):
            await asyncio.sleep(5)


async def _poll(api: DynamicClient, resource: Resource, namespace: str, name: str, missing: str) -> dict[str, Any]:
    """Retry transient refresh failures under the operation timeout.

    Returns:
        The latest controller observation.

    Raises:
        RuntimeError: If the resource disappears while polling.

    """
    while True:
        try:
            return await api.get(resource, name=name, namespace=namespace, serializer=resources.raw)
        except NotFoundError as exc:
            raise RuntimeError(missing) from exc
        except (TimeoutError, ApiException, aiohttp.ClientError):
            await asyncio.sleep(5)


async def _wait_for_job_condition(api: DynamicClient, namespace: str, name: str, wanted: Collection[str]) -> set[str]:
    """Poll one Job until Kubernetes reports a wanted condition as true.

    Returns:
        The Job's true condition types once a wanted condition appears.

    """
    missing = f"Migration Job '{name}' disappeared while waiting"
    while True:
        job = await _poll(api, resources.JOBS, namespace, name, missing)
        conditions = resources.true_conditions(job.get("status", {}))
        if not conditions.isdisjoint(wanted):
            return conditions
        await asyncio.sleep(5)


async def _stop_migrations(api: DynamicClient, namespace: str, solution_id: UUID, resume_job: str | None) -> None:
    """Suspend conflicting migrations and wait until their Pods stop using the schema."""
    # Preserve terminal Jobs for diagnostics and the current Job for interrupted retries.
    jobs = await api.get(resources.JOBS, namespace=namespace, label_selector=f"{SOLUTION_ID_LABEL}={solution_id}", serializer=resources.raw)
    for job in jobs["items"]:
        name = job["metadata"]["name"]
        if name == resume_job or resources.true_conditions(job.get("status", {})) & TERMINAL_JOB_CONDITIONS:
            continue

        # Controller acknowledgement precedes checking for remaining migration Pods.
        await api.patch(
            resources.JOBS,
            name=name,
            namespace=namespace,
            body={"spec": {"suspend": True}},
            content_type=resources.MERGE_PATCH,
            serializer=resources.raw,
        )
        await _wait_for_job_condition(api, namespace, name, {"Suspended"})
        await _wait_for_migration_pods(api, namespace, name)


async def _wait_for_rollout(api: DynamicClient, namespace: str, name: str) -> None:
    """Wait for the current Knative revision, surfacing explicit rollout failures.

    Raises:
        RuntimeError: If the Service disappears, Kubernetes capacity is exhausted, or Knative reports rollout failure.

    """
    # Poll status without repeatedly applying the same Solution revision.
    while True:
        deployed = await _poll(api, resources.KNATIVE_SERVICES, namespace, name, "Knative Solution Service disappeared during rollout")

        # Ignore stale failures while the controller observes a replacement or fallback revision.
        status = deployed.get("status")
        generation = deployed["metadata"].get("generation")
        if not isinstance(status, dict) or status.get("observedGeneration") not in {None, generation}:
            await asyncio.sleep(5)
            continue

        # Explicit False conditions fail; Unknown conditions still represent progress.
        conditions = status.get("conditions") or []
        for condition in conditions:
            if condition.get("status") != "False":
                continue

            # Translate capacity failures before exposing generic rollout diagnostics.
            message = condition.get("message", "")
            reason = condition.get("reason", "Unknown")
            if "exceeded quota" in message.lower():
                msg = "Kubernetes Solution capacity exhausted"
                raise RuntimeError(msg)

            # Other terminal controller failures retain their rollout diagnostics.
            if condition.get("type") in {"Ready", "ConfigurationsReady", "RoutesReady"}:
                msg = f"Knative Solution rollout failed ({reason}): {message}"
                raise RuntimeError(msg)

        # An older ready route cannot satisfy readiness for the desired revision.
        desired_revision = status.get("latestCreatedRevisionName")
        if (
            status.get("observedGeneration") == generation
            and desired_revision is not None
            and status.get("latestReadyRevisionName") == desired_revision
            and "Ready" in resources.true_conditions(status)
        ):
            return

        # Keep polling until the desired revision is fully observed.
        await asyncio.sleep(5)


async def apply(
    api: DynamicClient,
    organization_id: UUID,
    revision: Revision,
    secrets: dict[str, str],
    *,
    cpu_millicores: int,
) -> None:
    """Deploy one Solution and wait for its rollout.

    Raises:
        ValueError: If the application CPU limit is below its request.
        RuntimeError: If the migration Job fails or the Solution rollout fails.

    """
    # Render workload resources before the first cluster mutation.
    if cpu_millicores < SOLUTION_CPU_REQUEST_MILLICORES:
        msg = "Application CPU limit cannot be lower than its request"
        raise ValueError(msg)
    compute_namespace = namespace.compute(organization_id)
    solution_id = revision.solution_id
    registry_connection_id = revision.registry_connection_id
    migrate = revision.deployed_at is None
    migration_id = f"migration-{revision.id}"
    secret_id = f"revision-{revision.id}"
    migration, service = templates.readyml_list(
        files("src").joinpath(".static", "kubernetes", "solution.yml"),
        solution_id=str(solution_id),
        image=json.dumps(revision.image),
        cpu_millicores=cpu_millicores,
        cpu_request_millicores=SOLUTION_CPU_REQUEST_MILLICORES,
        namespace=compute_namespace,
        migration_id=migration_id,
        # Each release owns its migration and runtime credential references.
        secret_id=secret_id,
        pull_secrets=json.dumps([{"name": f"registry-{registry_connection_id}"}] if registry_connection_id is not None else []),
    )

    # Stop interrupted migrations before another release or fallback can use the schema.
    await _stop_migrations(api, compute_namespace, solution_id, resume_job=migration_id if migrate else None)

    # Keep each revision's environment isolated from the currently running Pods.
    await resources.apply(
        api,
        resources.SECRETS,
        {
            "metadata": {"name": secret_id, "namespace": compute_namespace, "labels": {SOLUTION_ID_LABEL: str(solution_id)}},
            "stringData": secrets,
        },
    )

    # Apply migrations once without restarting a failed migration container.
    if migrate:
        await resources.apply(api, resources.JOBS, migration)
        conditions = await _wait_for_job_condition(api, compute_namespace, migration_id, TERMINAL_JOB_CONDITIONS)

        # Treat the Kubernetes terminal condition as the authoritative Job outcome.
        if "Failed" in conditions:
            msg = f"Solution migration Job '{migration_id}' failed"
            raise RuntimeError(msg)

    # Knative owns revision Deployments, Services, routing, and scale-to-zero activation.
    await resources.apply(api, resources.KNATIVE_SERVICES, service)
    await _wait_for_rollout(api, compute_namespace, service["metadata"]["name"])


async def delete(api: DynamicClient, organization_id: UUID, solution_id: UUID) -> None:
    """Delete one Solution and wait until its Pods have terminated."""
    # Recheck only Kubernetes state while resources and Pods terminate.
    compute_namespace = namespace.compute(organization_id)
    selector = f"{SOLUTION_ID_LABEL}={solution_id}"
    while True:
        try:
            await api.get(resources.NAMESPACES, name=compute_namespace, serializer=resources.raw)
        except NotFoundError:
            return
        remaining = False

        # Delete the Service, retained migration Jobs, and revision secrets in order.
        for resource, filters in (
            (resources.KNATIVE_SERVICES, {"field_selector": f"metadata.name=solution-{solution_id}"}),
            (resources.JOBS, {"label_selector": selector}),
            (resources.SECRETS, {"label_selector": selector}),
        ):
            result = await api.get(resource, namespace=compute_namespace, serializer=resources.raw, **filters)
            for item in result["items"]:
                remaining = True
                metadata = item["metadata"]
                if metadata.get("deletionTimestamp") is None:
                    await api.delete(resource, name=metadata["name"], namespace=compute_namespace, serializer=resources.raw)

        # Provider cleanup must not race a remaining Pod that can still use runtime credentials.
        if not remaining and next(await pods.active(api, compute_namespace, selector), None) is None:
            return
        await asyncio.sleep(5)


async def logs(api: DynamicClient, organization_id: UUID, solution_id: UUID) -> list[str]:
    """Return recent logs for one managed Solution Pod.

    Returns:
        Recent Solution log lines, or migration logs and status when no Solution Pod is available.

    Raises:
        RuntimeError: If no suitable Pod is available or Kubernetes log retrieval times out.

    """
    compute_namespace = namespace.compute(organization_id)
    msg = "Solution logs unavailable"
    try:
        result = await api.get(
            resources.PODS,
            namespace=compute_namespace,
            label_selector=f"{SOLUTION_ID_LABEL}={solution_id}",
            serializer=resources.raw,
        )
    except (TimeoutError, ApiException, aiohttp.ClientError) as exc:
        raise RuntimeError(msg) from exc

    migration = None
    container = "solution"
    for pod in result["items"]:
        if pod["metadata"].get("labels", {}).get("longlink.io/component") == "migration":
            migration = pod
        elif pod.get("status", {}).get("phase") not in pods.TERMINAL_PHASES:
            name = pod["metadata"]["name"]
            break
    else:
        if migration is None:
            raise RuntimeError(msg)
        name = migration["metadata"]["name"]
        phase = migration.get("status", {}).get("phase")
        if phase != "Failed":
            return [f"Migration Pod {name} is {phase or 'unknown'}; Solution Pod unavailable"]
        container = None

    core = client.CoreV1Api(api.client)
    try:
        output = await core.read_namespaced_pod_log(name, compute_namespace, container=container, tail_lines=200)
    except (TimeoutError, ApiException, aiohttp.ClientError) as exc:
        raise RuntimeError(msg) from exc
    lines = output.splitlines()
    return lines if container else [f"Migration Pod {name} failed:", *lines]
