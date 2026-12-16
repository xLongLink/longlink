import asyncio
from kubernetes.aio.dynamic import DynamicClient
from src.kubernetes.resources import Manifest, Namespace
from kubernetes.aio.dynamic.exceptions import NotFoundError


async def apply(resource: Manifest) -> None:
    """Create or patch one Kubernetes resource to its desired manifest."""
    # Patch the common existing-resource path without a separate presence query.
    try:
        await resource.patch(resource.raw)
    except NotFoundError:
        await resource.create()


async def delete_namespace(api: DynamicClient, name: str) -> None:
    """Delete one Namespace and wait until Kubernetes reports its absence."""
    # Issue deletion once and wait for Kubernetes to report terminal absence.
    resource = Namespace(name, api=api)
    try:
        await resource.delete()
    except NotFoundError:
        return

    # Deletion acknowledgement does not imply the resource is already gone.
    async with asyncio.timeout(600):
        while True:
            if not await resource.exists():
                return
            await asyncio.sleep(1)
