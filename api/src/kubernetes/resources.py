from typing import Any
from kubernetes.aio.dynamic import DynamicClient
from kubernetes.aio.dynamic.resource import Resource
from kubernetes.aio.dynamic.exceptions import NotFoundError

NAMESPACES = Resource(prefix="api", api_version="v1", kind="Namespace", name="namespaces")
SECRETS = Resource(prefix="api", api_version="v1", kind="Secret", name="secrets", namespaced=True)
CONFIG_MAPS = Resource(prefix="api", api_version="v1", kind="ConfigMap", name="configmaps", namespaced=True)
QUOTAS = Resource(prefix="api", api_version="v1", kind="ResourceQuota", name="resourcequotas", namespaced=True)
PODS = Resource(prefix="api", api_version="v1", kind="Pod", name="pods", namespaced=True)
SERVICES = Resource(prefix="api", api_version="v1", kind="Service", name="services", namespaced=True)
POLICIES = Resource(
    prefix="apis",
    group="networking.k8s.io",
    api_version="v1",
    kind="NetworkPolicy",
    name="networkpolicies",
    namespaced=True,
)
DEPLOYMENTS = Resource(prefix="apis", group="apps", api_version="v1", kind="Deployment", name="deployments", namespaced=True)
JOBS = Resource(prefix="apis", group="batch", api_version="v1", kind="Job", name="jobs", namespaced=True)
STORAGE_CLASSES = Resource(prefix="apis", group="storage.k8s.io", api_version="v1", kind="StorageClass", name="storageclasses")
CLUSTERS = Resource(prefix="apis", group="postgresql.cnpg.io", api_version="v1", kind="Cluster", name="clusters", namespaced=True)
KNATIVE_SERVICES = Resource(prefix="apis", group="serving.knative.dev", api_version="v1", kind="Service", name="services", namespaced=True)
MERGE_PATCH = "application/merge-patch+json"


def raw(_client: DynamicClient, data: dict[str, Any]) -> dict[str, Any]:
    """Keep API responses in the same format as rendered manifests.

    Returns:
        The decoded Kubernetes JSON document.

    """
    return data


async def apply(api: DynamicClient, resource: Resource, body: dict[str, Any]) -> None:
    """Merge desired fields, creating the resource only if it is missing."""
    try:
        await api.patch(resource, body=body, content_type=MERGE_PATCH, serializer=raw)
    except NotFoundError:
        await api.create(resource, body=body, serializer=raw)


def true_conditions(status: dict[str, Any]) -> set[str]:
    """Read controller acknowledgements.

    Returns:
        Condition types explicitly marked true.

    """
    return {
        condition["type"]
        for condition in status.get("conditions") or []
        if condition.get("status") == "True" and isinstance(condition.get("type"), str)
    }
