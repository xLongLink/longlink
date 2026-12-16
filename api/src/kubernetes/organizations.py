from uuid import UUID
from typing import TYPE_CHECKING
from decimal import Decimal
from src.utils import templates
from src.kubernetes import utils, namespace
from collections.abc import Mapping, Collection
from importlib.resources import files
from src.kubernetes.resources import Pod, Namespace, NetworkPolicy, ResourceQuota
from src.models.organizations import MAX_SOLUTIONS, MAX_SOLUTION_CPU_MILLICORES
from kubernetes.utils.quantity import parse_quantity
from kubernetes.aio.dynamic.exceptions import NotFoundError

if TYPE_CHECKING:
    from kubernetes.aio.dynamic import DynamicClient


def pod_capacity(pod: Pod, resources: Collection[str]) -> dict[str, Decimal]:
    """Account for regular containers, init-container peaks, and Pod overhead.

    Returns:
        Resource usage in base units, excluding completed Pods.

    Raises:
        ValueError: If a regular container omits a required resource bound.

    """
    allocated = dict.fromkeys(resources, Decimal(0))
    if pod.terminal:
        return allocated
    for resource in resources:
        if resource == "pods":
            allocated[resource] = Decimal(1)
            continue
        section, name = resource.split(".")
        regular = Decimal(0)
        for container in pod.spec.get("containers", []):
            capacity = container.get("resources", {}).get(section, {}).get(name)
            if capacity is None:
                msg = "Existing application Pods and sidecars must declare CPU and RAM requests and limits"
                raise ValueError(msg)
            regular += parse_quantity(capacity)
        initial = max(
            (
                parse_quantity(container.get("resources", {}).get(section, {}).get(name, "0"))
                for container in pod.spec.get("initContainers", [])
            ),
            default=Decimal(0),
        )
        allocated[resource] = max(regular, initial) + parse_quantity(pod.spec.get("overhead", {}).get(name, "0"))
    return allocated


def _validate_quota(limits: Mapping[str, str], usage: Mapping[str, str | Decimal]) -> None:
    """Check usage against the requested namespace quota.

    Raises:
        ValueError: If any resource exceeds its requested limit.

    """
    for resource, limit in limits.items():
        if parse_quantity(usage.get(resource, "0")) > parse_quantity(limit):
            msg = "Application capacity cannot shrink below admitted Kubernetes usage"
            raise ValueError(msg)


async def apply(api: "DynamicClient", organization_id: UUID, *, cpu_millicores: int, ram_bytes: int) -> None:
    """Create one Organization Namespace boundary for its explicit lifecycle.

    Raises:
        ValueError: If CPU or RAM capacity is invalid, existing Pods omit resource bounds,
            or the requested allocation is below admitted Kubernetes usage.

    """
    # Render and apply only the requested Organization boundary.
    compute_namespace = namespace.compute(organization_id)
    if cpu_millicores <= 0 or ram_bytes <= 0:
        msg = "Applications require positive CPU and RAM capacity"
        raise ValueError(msg)
    application_cpu = min(MAX_SOLUTION_CPU_MILLICORES, cpu_millicores)
    slots = min(MAX_SOLUTIONS, cpu_millicores // application_cpu, ram_bytes // (256 * 1024**2))
    if slots < 1:
        msg = "Applications require at least 256Mi RAM capacity"
        raise ValueError(msg)

    # Fund bounded queue proxies and one migration/revision overlap, not billable capacity.
    namespace_manifest, quota_manifest, network_policy = templates.readyml_list(
        files("src").joinpath(".static", "kubernetes", "organization.yml"),
        namespace=compute_namespace,
        cpu_millicores=cpu_millicores + (slots + 1) * 200 + application_cpu,
        ram_bytes=ram_bytes + (slots + 1) * 128 * 1024**2 + 256 * 1024**2,
        pods=slots + 1,
    )

    # Apply the Namespace before its policy through the lifecycle owner's connection.
    compute_boundary = Namespace(namespace_manifest, api=api)
    await utils.apply(compute_boundary)

    # Lowering admission does not evict running Pods; reject an overcommitted shrink.
    quota = ResourceQuota(quota_manifest, api=api)
    desired_capacity = quota.spec["hard"]
    allocated = dict.fromkeys(desired_capacity, Decimal(0))

    # Old revisions and injected sidecars must be bounded even before a quota exists.
    async for candidate in Pod.list(api=api, namespace=compute_namespace):
        usage = pod_capacity(candidate, desired_capacity.keys())
        for resource, capacity in usage.items():
            allocated[resource] += capacity
    _validate_quota(desired_capacity, allocated)

    # The controller's accounting also includes admission that raced the live-Pod listing.
    observed = ResourceQuota(quota.name, namespace=compute_namespace, api=api)
    try:
        await observed.refresh()
    except NotFoundError:
        pass
    else:
        _validate_quota(desired_capacity, observed.raw.get("status", {}).get("used", {}))

    # Namespace quotas include bounded platform headroom in addition to purchased capacity.
    await utils.apply(quota)
    boundary_policy = NetworkPolicy(network_policy, api=api)
    await utils.apply(boundary_policy)
