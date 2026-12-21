from uuid import UUID
from typing import TYPE_CHECKING, Any
from decimal import Decimal
from src.utils import templates
from contextlib import suppress
from src.kubernetes import pods, namespace, resources
from collections.abc import Mapping
from importlib.resources import files
from src.models.organizations import MAX_SOLUTIONS, solution_cpu_millicores
from kubernetes.utils.quantity import parse_quantity
from kubernetes.aio.dynamic.exceptions import NotFoundError

if TYPE_CHECKING:
    from kubernetes.aio.dynamic import DynamicClient


def _add_pod_capacity(spec: dict[str, Any], allocated: dict[str, Decimal]) -> None:
    """Account for regular containers, init-container peaks, and Pod overhead.

    Raises:
        ValueError: If a regular container omits a required resource bound.

    """
    for resource in allocated:
        if resource == "pods":
            allocated[resource] += 1
            continue
        section, name = resource.split(".")
        regular = Decimal(0)
        for container in spec.get("containers", []):
            capacity = container.get("resources", {}).get(section, {}).get(name)
            if capacity is None:
                msg = "Existing application Pods and sidecars must declare CPU and RAM requests and limits"
                raise ValueError(msg)
            regular += parse_quantity(capacity)
        initial = max(
            (
                parse_quantity(container.get("resources", {}).get(section, {}).get(name, "0"))
                for container in spec.get("initContainers", [])
            ),
            default=Decimal(0),
        )
        allocated[resource] += max(regular, initial) + parse_quantity(spec.get("overhead", {}).get(name, "0"))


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
    application_cpu = solution_cpu_millicores(cpu_millicores)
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
    await resources.apply(api, resources.NAMESPACES, namespace_manifest)

    # Lowering admission does not evict running Pods; reject an overcommitted shrink.
    desired_capacity = quota_manifest["spec"]["hard"]
    allocated = dict.fromkeys(desired_capacity, Decimal(0))

    # Old revisions and injected sidecars must be bounded even before a quota exists.
    for pod in await pods.active(api, compute_namespace):
        _add_pod_capacity(pod["spec"], allocated)
    _validate_quota(desired_capacity, allocated)

    # The controller's accounting also includes admission that raced the live-Pod listing.
    with suppress(NotFoundError):
        observed = await api.get(
            resources.QUOTAS,
            name=quota_manifest["metadata"]["name"],
            namespace=compute_namespace,
            serializer=resources.raw,
        )
        _validate_quota(desired_capacity, observed.get("status", {}).get("used", {}))

    # Namespace quotas include bounded platform headroom in addition to purchased capacity.
    await resources.apply(api, resources.QUOTAS, quota_manifest)
    await resources.apply(api, resources.POLICIES, network_policy)
