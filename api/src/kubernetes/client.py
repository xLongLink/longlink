import json
import asyncio
import hashlib
from contextlib import AsyncExitStack
from kubernetes.aio import client, config
from src.kubernetes import resources
from src.models.computes import kubeconfig_mapping
from kubernetes.aio.dynamic import DynamicClient
from kubernetes.aio.config.config_exception import ConfigException

# Retain each loop's borrowed clients until the Platform lifespan stops their consumers.
_api_clients: dict[asyncio.AbstractEventLoop, dict[bytes, DynamicClient]] = {}


async def dispose_clients() -> None:
    """Close the current Platform loop's shared Kubernetes transports at shutdown."""
    # Detach ownership before cleanup so repeated shutdown cannot close the same clients twice.
    clients = _api_clients.pop(asyncio.get_running_loop(), {})

    async with AsyncExitStack() as connections:
        for connection in clients.values():
            connections.push_async_callback(connection.client.close)


async def api(kubeconfig: dict[str, object]) -> DynamicClient:
    """Borrow the loop-local Kubernetes client owned by the Platform lifespan.

    Returns:
        The shared Kubernetes client for this event loop and kubeconfig.

    Raises:
        ConfigException: If the selected cluster omits its server address.

    """
    key = hashlib.sha256(json.dumps(kubeconfig, sort_keys=True).encode()).digest()
    clients = _api_clients.setdefault(asyncio.get_running_loop(), {})
    if key not in clients:
        configuration = client.Configuration(host="")
        await config.load_kube_config_from_dict(kubeconfig_mapping(kubeconfig), client_configuration=configuration)
        if not configuration.host:
            msg = "Kubernetes kubeconfig must specify a server"
            raise ConfigException(msg)
        transport = client.ApiClient(configuration)
        clients[key] = DynamicClient(transport)
    return clients[key]


async def cluster_uid(api: DynamicClient) -> str:
    """Return the stable UID of the configured Kubernetes cluster.

    Returns:
        The kube-system namespace UID identifying the cluster.

    Raises:
        RuntimeError: If the cluster does not expose a nonempty identity.

    """
    # The system Namespace provides an identity independent of kubeconfig aliases.
    system = await api.get(resources.NAMESPACES, name="kube-system", serializer=resources.raw)
    metadata = system.get("metadata")
    uid = metadata.get("uid") if isinstance(metadata, dict) else None
    if not isinstance(uid, str) or not uid:
        msg = "Kubernetes cluster identity is unavailable"
        raise RuntimeError(msg)
    return uid
