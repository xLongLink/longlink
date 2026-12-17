from typing import Any, Self, ClassVar
from decimal import Decimal
from kubernetes.aio import watch, client
from collections.abc import AsyncIterator
from kubernetes.aio.dynamic import DynamicClient
from kubernetes.utils.quantity import parse_quantity
from kubernetes.aio.dynamic.resource import Resource
from kubernetes.aio.dynamic.exceptions import NotFoundError


def _manifest(_client: DynamicClient, data: dict[str, Any]) -> dict[str, Any]:
    """Keep Kubernetes JSON field names and arbitrary custom resource fields intact.

    Returns:
        The decoded manifest.

    """
    return data


class Manifest:
    """Bind a desired or observed manifest to one cluster and API resource."""

    resource: ClassVar[Resource]

    def __init__(self, document: str | dict[str, Any], *, api: DynamicClient, namespace: str | None = None) -> None:
        """Accept a rendered manifest or a named lookup."""
        self.api = api
        self.raw = {"metadata": {"name": document}} if isinstance(document, str) else document
        if namespace is not None:
            self.raw["metadata"]["namespace"] = namespace

    @property
    def metadata(self) -> dict[str, Any]:
        """Kubernetes object identity and annotations."""
        return self.raw["metadata"]

    @property
    def name(self) -> str:
        """Name within the resource scope."""
        return self.metadata["name"]

    @property
    def spec(self) -> dict[str, Any]:
        """Desired state."""
        return self.raw["spec"]

    async def refresh(self) -> None:
        """Replace local state with the current API object."""
        self.raw = await self.api.get(self.resource, name=self.name, namespace=self.metadata.get("namespace"), serializer=_manifest)

    async def apply(self) -> None:
        """Patch the desired manifest, creating it only when missing."""
        try:
            await self.patch(self.raw)
        except NotFoundError:
            await self.api.create(self.resource, body=self.raw, serializer=_manifest)

    async def patch(self, payload: dict[str, Any] | list[dict[str, Any]]) -> None:
        """Merge desired fields or apply a conditional JSON patch."""
        await self.api.patch(
            self.resource,
            name=self.name,
            namespace=self.metadata.get("namespace"),
            body=payload,
            content_type="application/json-patch+json" if isinstance(payload, list) else "application/merge-patch+json",
            serializer=_manifest,
        )

    async def delete(self) -> None:
        """Request deletion by name within the manifest's namespace."""
        await self.api.delete(self.resource, name=self.name, namespace=self.metadata.get("namespace"), serializer=_manifest)

    @classmethod
    async def list(
        cls,
        *,
        api: DynamicClient,
        namespace: str | None = None,
        label_selector: str | None = None,
        field_selector: str | None = None,
    ) -> AsyncIterator[Self]:
        """List matching resources.

        Yields:
            Each observed manifest bound to the originating cluster.

        """
        response = await api.get(
            cls.resource,
            namespace=namespace,
            label_selector=label_selector,
            field_selector=field_selector,
            serializer=_manifest,
        )
        for item in response["items"]:
            yield cls(item, api=api)


class Namespace(Manifest):
    """Cluster-scoped tenant boundary."""

    resource = Resource(prefix="api", api_version="v1", kind="Namespace", name="namespaces")

    async def exists(self) -> bool:
        """Check namespace presence.

        Returns:
            Whether the namespace still exists, including while terminating.

        """
        try:
            await self.refresh()
        except NotFoundError:
            return False
        return True


class Secret(Manifest):
    """Namespaced credentials and trust material."""

    resource = Resource(prefix="api", api_version="v1", kind="Secret", name="secrets", namespaced=True)


class ConfigMap(Manifest):
    """Compute release configuration."""

    resource = Resource(prefix="api", api_version="v1", kind="ConfigMap", name="configmaps", namespaced=True)


class ResourceQuota(Manifest):
    """Namespace admission limits."""

    resource = Resource(prefix="api", api_version="v1", kind="ResourceQuota", name="resourcequotas", namespaced=True)


class NetworkPolicy(Manifest):
    """Tenant network isolation policy."""

    resource = Resource(
        prefix="apis",
        group="networking.k8s.io",
        api_version="v1",
        kind="NetworkPolicy",
        name="networkpolicies",
        namespaced=True,
    )


class Deployment(Manifest):
    """Controller rollout state."""

    resource = Resource(prefix="apis", group="apps", api_version="v1", kind="Deployment", name="deployments", namespaced=True)


class Job(Manifest):
    """Revision migration workload."""

    resource = Resource(prefix="apis", group="batch", api_version="v1", kind="Job", name="jobs", namespaced=True)

    @property
    def true_conditions(self) -> set[str]:
        """Condition types explicitly acknowledged by the Job controller."""
        return {
            condition["type"]
            for condition in self.raw.get("status", {}).get("conditions", [])
            if condition.get("status") == "True" and isinstance(condition.get("type"), str)
        }


class StorageClassResource(Manifest):
    """Cluster-wide storage provisioner."""

    resource = Resource(prefix="apis", group="storage.k8s.io", api_version="v1", kind="StorageClass", name="storageclasses")


class ClusterResource(Manifest):
    """CloudNativePG database cluster."""

    resource = Resource(prefix="apis", group="postgresql.cnpg.io", api_version="v1", kind="Cluster", name="clusters", namespaced=True)

    @property
    def storage_bytes(self) -> Decimal:
        """Configured persistent storage in bytes, without rounding."""
        return parse_quantity(self.spec["storage"]["size"])


class KnativeServiceResource(Manifest):
    """Knative revision and routing state."""

    resource = Resource(prefix="apis", group="serving.knative.dev", api_version="v1", kind="Service", name="services", namespaced=True)


class Pod(Manifest):
    """Workload state and diagnostics."""

    resource = Resource(prefix="api", api_version="v1", kind="Pod", name="pods", namespaced=True)

    @classmethod
    async def first_active(cls, *, api: DynamicClient, namespace: str, label_selector: str | None = None) -> Self | None:
        """Find a Pod that may still use application resources.

        Returns:
            The first non-terminal Pod, or None if all matching Pods have finished.

        """
        async for pod in cls.list(api=api, namespace=namespace, label_selector=label_selector):
            if not pod.terminal:
                return pod
        return None

    @property
    def ready(self) -> bool:
        """Whether the Pod is ready and not terminating."""
        if self.metadata.get("deletionTimestamp") is not None:
            return False
        conditions = self.raw.get("status", {}).get("conditions", [])
        return any(condition.get("type") == "Ready" and condition.get("status") == "True" for condition in conditions)

    @property
    def phase(self) -> str | None:
        """Current lifecycle phase, if reported by Kubernetes."""
        phase = self.raw.get("status", {}).get("phase")
        return phase if isinstance(phase, str) else None

    @property
    def terminal(self) -> bool:
        """Whether Kubernetes has confirmed that the Pod finished."""
        return self.phase in {"Succeeded", "Failed"}

    async def wait_terminated(self) -> bool:
        """Watch this Pod from its last observed resource version.

        Returns:
            True on deletion or a terminal phase, False if the watch ended first.

        """
        core = client.CoreV1Api(self.api.client)
        async with watch.Watch() as events:
            async for event in events.stream(
                core.list_namespaced_pod,
                namespace=self.metadata["namespace"],
                field_selector=f"metadata.name={self.name}",
                resource_version=self.metadata["resourceVersion"],
                timeout_seconds=30,
            ):
                if event["type"] == "DELETED":
                    return True
                updated = Pod(event["raw_object"], api=self.api)
                if updated.terminal:
                    return True
        return False

    async def logs(self, *, container: str | None = None) -> list[str]:
        """Read recent Pod output.

        Returns:
            Log lines from the selected container.

        """
        core = client.CoreV1Api(self.api.client)
        output = await core.read_namespaced_pod_log(self.name, self.metadata["namespace"], container=container, tail_lines=200)
        return output.splitlines()
