import kr8s
import asyncio
from typing import cast
from contextlib import AsyncExitStack
from kr8s.asyncio import Api
from kr8s.asyncio.objects import Namespace

# Retain each loop's borrowed clients until the Platform lifespan stops their consumers.
_api_clients: dict[asyncio.AbstractEventLoop, set[Api]] = {}


async def dispose_clients() -> None:
    """Close the current Platform loop's shared Kubernetes transports at shutdown."""
    # Detach ownership before cleanup so repeated shutdown cannot close the same clients twice.
    clients = _api_clients.pop(asyncio.get_running_loop(), set())

    # kr8s has no public close method; close its current sessions even if another close fails.
    async with AsyncExitStack() as connections:
        for api in clients:
            if api._session is not None:
                connections.push_async_callback(api._session.aclose)


async def api(kubeconfig: dict[str, object]) -> Api:
    """Borrow the loop-local kr8s client owned by the Platform lifespan.

    Returns:
        The shared Kubernetes client for this event loop and kubeconfig.

    """
    # kr8s caches clients by configuration and event loop.
    connection = await kr8s.asyncio.api(kubeconfig=cast("str", kubeconfig), serviceaccount="")
    _api_clients.setdefault(asyncio.get_running_loop(), set()).add(connection)
    return connection


async def cluster_uid(api: Api) -> str:
    """Return the stable UID of the configured Kubernetes cluster.

    Returns:
        The kube-system namespace UID identifying the cluster.

    Raises:
        RuntimeError: If the cluster does not expose a nonempty identity.

    """
    # The system Namespace provides an identity independent of kubeconfig aliases.
    system = Namespace("kube-system", api=api)
    await system.refresh()
    metadata = system.raw.get("metadata")
    uid = metadata.get("uid") if isinstance(metadata, dict) else None
    if not isinstance(uid, str) or not uid:
        msg = "Kubernetes cluster identity is unavailable"
        raise RuntimeError(msg)
    return uid
