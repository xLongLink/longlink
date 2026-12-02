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


# Keep shared API connections separate from operation-owned tunnels.
class Kubernetes:
    """Borrow one Compute API connection for resource workflows.

    Database resources have dedicated Organization namespaces; Solutions run in
    the Organization compute namespace. Resource operations borrow this client's
    lazy kr8s connection. Database and storage workflows own their tunnel scopes.
    """

    def __init__(self, kubeconfig: dict[str, object]) -> None:
        """Initialize one lazy cluster connection."""

        self._kubeconfig = kubeconfig

    async def api(self) -> Api:
        """Return the cached kr8s client for the configured cluster."""

        # Lazily borrow the loop-local connection from kr8s rather than caching it in this wrapper.
        api = await kr8s.asyncio.api(kubeconfig=cast(str, self._kubeconfig), serviceaccount="")

        # Only the Platform lifespan owns the borrowed transport.
        _api_clients.setdefault(asyncio.get_running_loop(), set()).add(api)
        return api

    async def cluster_uid(self) -> str:
        """Return the stable UID of the configured Kubernetes cluster."""

        # The system Namespace is created with the cluster and provides an identity independent of kubeconfig aliases.
        system = Namespace("kube-system", api=await self.api())
        await system.refresh()
        metadata = system.raw.get("metadata")
        uid = metadata.get("uid") if isinstance(metadata, dict) else None
        if not isinstance(uid, str) or not uid:
            raise RuntimeError("Kubernetes cluster identity is unavailable")
        return uid
