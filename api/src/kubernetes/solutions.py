import json
import httpx
import asyncio
from kr8s import ServerError, NotFoundError, APITimeoutError, ConnectionClosedError
from uuid import UUID
from typing import cast
from src.utils import templates
from contextlib import aclosing
from kr8s.asyncio import Api
from src.kubernetes import utils, namespace
from collections.abc import AsyncIterator
from importlib.resources import files
from kr8s.asyncio.objects import Job, Pod, Secret, APIObject, Namespace, new_class
from src.database.models.solutions import Revision

SOLUTION_ID_LABEL = "longlink.io/solution-id"
SOLUTION_CPU_REQUEST_MILLICORES = 100
TERMINAL_POD_PHASES = frozenset({"Succeeded", "Failed"})
KnativeServiceResource = new_class("Service", "serving.knative.dev/v1", asyncio=True, plural="services")


async def _active_pod(api: Api, namespace: str, selector: dict[str, str]) -> Pod | None:
    """Find a Pod that still blocks cleanup.

    Returns:
        The first non-terminal Pod, or None when cleanup can proceed.

    """
    # Missing or non-terminal phases still block schema and credential cleanup.
    async for candidate in Pod.list(api=api, namespace=namespace, label_selector=selector):
        pod = cast("Pod", candidate)
        if pod.raw.get("status", {}).get("phase") not in TERMINAL_POD_PHASES:
            return pod
    return None


async def _wait_for_migration_pods(api: Api, namespace: str, job_name: str) -> None:
    """Recheck all migration Pods after termination or a dropped watch."""
    while pod := await _active_pod(api, namespace, {"job-name": job_name}):
        try:
            async with asyncio.timeout(30), aclosing(pod.watch()) as events:
                async for event, updated in events:
                    if event == "DELETED" or updated.raw.get("status", {}).get("phase") in TERMINAL_POD_PHASES:
                        break
                else:
                    await asyncio.sleep(1)
        except TimeoutError:
            continue
        except (APITimeoutError, ConnectionClosedError, ServerError, httpx.HTTPError):
            await asyncio.sleep(5)


async def _delete_resources(resources: AsyncIterator[APIObject]) -> bool:
    """Delete listed resources that Kubernetes is not already terminating.

    Returns:
        Whether matching resources remain, including those already terminating.

    """
    remaining = False

    # Deletion is asynchronous; any observed resource requires another poll.
    async for resource in resources:
        remaining = True
        if resource.metadata.get("deletionTimestamp") is None:
            await resource.delete()
    return remaining


async def _wait_for_job_condition(job: Job, wanted: set[str]) -> set[str]:
    """Poll one Job until Kubernetes reports a wanted condition as true.

    Returns:
        The Job's true condition types once a wanted condition appears.

    Raises:
        RuntimeError: If the migration Job disappears while polling.

    """
    # Poll with refresh so a dropped watch stream cannot fail the operation.
    while True:
        try:
            await job.refresh()

        # A vanished migration cannot be treated as a successful completion.
        except NotFoundError as exc:
            msg = f"Migration Job '{job.name}' disappeared while waiting"
            raise RuntimeError(msg) from exc

        # Transient transport failures retry under the operation timeout.
        except (APITimeoutError, ConnectionClosedError, ServerError, httpx.HTTPError):
            await asyncio.sleep(5)
            continue

        # Treat only explicit true conditions as terminal acknowledgement.
        conditions = {
            condition["type"]
            for condition in job.raw.get("status", {}).get("conditions", [])
            if condition.get("status") == "True" and isinstance(condition.get("type"), str)
        }
        if conditions & wanted:
            return conditions
        await asyncio.sleep(5)


async def _stop_migrations(api: Api, namespace: str, solution_id: UUID, resume_job: str | None) -> None:
    """Suspend conflicting migrations and wait until their Pods stop using the schema."""
    # Preserve terminal Jobs for diagnostics and the current Job for interrupted retries.
    async for candidate in Job.list(api=api, namespace=namespace, label_selector={SOLUTION_ID_LABEL: str(solution_id)}):
        job = cast("Job", candidate)
        if job.name == resume_job:
            continue

        # Completed Jobs cannot still mutate the database.
        if any(
            condition.get("type") in {"Complete", "Failed"} and condition.get("status") == "True"
            for condition in job.raw.get("status", {}).get("conditions", [])
        ):
            continue

        # Controller acknowledgement precedes checking for remaining migration Pods.
        await job.patch({"spec": {"suspend": True}})
        await _wait_for_job_condition(job, {"Suspended"})
        await _wait_for_migration_pods(api, namespace, job.name)


async def _wait_for_rollout(deployed: APIObject) -> None:
    """Wait for the current Knative revision, surfacing explicit rollout failures.

    Raises:
        RuntimeError: If the Service disappears, Kubernetes capacity is exhausted, or Knative reports rollout failure.

    """
    # Poll status without repeatedly applying the same Solution revision.
    while True:
        try:
            await deployed.refresh()

        # A deleted Knative Service cannot complete this rollout.
        except NotFoundError as exc:
            msg = "Knative Solution Service disappeared during rollout"
            raise RuntimeError(msg) from exc

        # Transient transport failures retry under the operation timeout.
        except (APITimeoutError, ConnectionClosedError, ServerError, httpx.HTTPError):
            await asyncio.sleep(5)
            continue

        # Ignore stale failures while the controller observes a replacement or fallback revision.
        status = deployed.raw.get("status")
        generation = deployed.metadata.get("generation")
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
            and any(condition.get("type") == "Ready" and condition.get("status") == "True" for condition in conditions)
        ):
            return

        # Keep polling until the desired revision is fully observed.
        await asyncio.sleep(5)


async def apply(
    api: "Api",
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
        namespace=compute_namespace,
        migration_id=migration_id,
        # Each release owns its migration and runtime credential references.
        secret_id=secret_id,
        pull_secrets=json.dumps([{"name": f"registry-{registry_connection_id}"}] if registry_connection_id is not None else []),
    )

    # Stop interrupted migrations before another release or fallback can use the schema.
    await _stop_migrations(api, compute_namespace, solution_id, resume_job=migration_id if migrate else None)

    # Keep each revision's environment isolated from the currently running Pods.
    solution_secret = Secret(
        {
            "metadata": {"name": secret_id, "namespace": compute_namespace, "labels": {SOLUTION_ID_LABEL: str(solution_id)}},
            "stringData": secrets,
        },
        api=api,
    )
    await utils.apply(solution_secret)

    # Apply migrations once without restarting a failed migration container.
    if migrate:
        migration_job = Job(migration, api=api)
        await utils.apply(migration_job)
        conditions = await _wait_for_job_condition(migration_job, {"Complete", "Failed"})

        # Treat the Kubernetes terminal condition as the authoritative Job outcome.
        if "Failed" in conditions:
            msg = f"Solution migration Job '{migration_id}' failed"
            raise RuntimeError(msg)

    # Knative owns revision Deployments, Services, routing, and scale-to-zero activation.
    deployed = KnativeServiceResource(service, api=api)
    await utils.apply(deployed)
    await _wait_for_rollout(deployed)


async def delete(api: "Api", organization_id: UUID, solution_id: UUID) -> None:
    """Delete one Solution and wait until its Pods have terminated."""
    # Recheck only Kubernetes state while resources and Pods terminate.
    compute_namespace = namespace.compute(organization_id)
    namespace_resource = Namespace(compute_namespace, api=api)
    while await namespace_resource.exists():
        remaining = False

        # Delete the Service, retained migration Jobs, and revision secrets in order.
        for resources in (
            KnativeServiceResource.list(api=api, namespace=compute_namespace, field_selector={"metadata.name": f"solution-{solution_id}"}),
            Job.list(api=api, namespace=compute_namespace, label_selector={SOLUTION_ID_LABEL: str(solution_id)}),
            Secret.list(api=api, namespace=compute_namespace, label_selector={SOLUTION_ID_LABEL: str(solution_id)}),
        ):
            # Any remaining kind requires another cleanup pass.
            if await _delete_resources(cast("AsyncIterator[APIObject]", resources)):
                remaining = True

        # Provider cleanup must not race a remaining Pod that can still use runtime credentials.
        if not remaining and await _active_pod(api, compute_namespace, {SOLUTION_ID_LABEL: str(solution_id)}) is None:
            return
        await asyncio.sleep(5)


async def logs(api: "Api", organization_id: UUID, solution_id: UUID) -> list[str]:
    """Return recent logs for one managed Solution Pod.

    Returns:
        Recent Solution log lines, or migration logs and status when no Solution Pod is available.

    Raises:
        RuntimeError: If no suitable Pod is available or Kubernetes log retrieval times out.

    """
    try:
        pod = await _log_pod(api, organization_id, solution_id)
        return await _pod_logs(pod)

    # Cluster lookup failures share the same public logs-unavailable contract.
    except (APITimeoutError, ConnectionClosedError, NotFoundError, ServerError) as exc:
        msg = "Solution logs unavailable"
        raise RuntimeError(msg) from exc


async def _log_pod(api: "Api", organization_id: UUID, solution_id: UUID) -> Pod:
    """Select a live application Pod before falling back to migration diagnostics.

    Returns:
        The first live application Pod, or the last migration Pod if no application is live.

    Raises:
        RuntimeError: If no suitable Pod is available.

    """
    compute_namespace = namespace.compute(organization_id)
    migration_pod: Pod | None = None
    async for candidate in Pod.list(api=api, namespace=compute_namespace, label_selector={SOLUTION_ID_LABEL: str(solution_id)}):
        pod = cast("Pod", candidate)
        phase = pod.raw.get("status", {}).get("phase")
        component = pod.metadata.get("labels", {}).get("longlink.io/component")
        if component != "migration" and phase not in TERMINAL_POD_PHASES:
            return pod
        if component == "migration":
            migration_pod = pod
    if migration_pod is None:
        msg = "Solution logs unavailable"
        raise RuntimeError(msg)
    return migration_pod


async def _pod_logs(pod: Pod) -> list[str]:
    """Read bounded application logs or explain the selected migration's status.

    Returns:
        Recent application output, failed migration output, or migration status.

    """
    if pod.metadata.get("labels", {}).get("longlink.io/component") != "migration":
        return [line async for line in pod.logs(container="solution", tail_lines=200)]
    phase = pod.raw.get("status", {}).get("phase")
    name = pod.metadata["name"]
    if phase == "Failed":
        output = [line async for line in pod.logs(tail_lines=200)]
        return [f"Migration Pod {name} failed:", *output]
    return [f"Migration Pod {name} is {phase or 'unknown'}; Solution Pod unavailable"]
