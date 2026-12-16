import asyncio
from contextlib import suppress
from kubernetes.aio.dynamic import DynamicClient
from src.kubernetes.resources import Namespace
from kubernetes.aio.dynamic.exceptions import NotFoundError


async def delete_namespace(api: DynamicClient, name: str) -> None:
    """Delete one Namespace and wait until Kubernetes reports its absence."""
    # Issue deletion once and wait for Kubernetes to report terminal absence.
    resource = Namespace(name, api=api)
    with suppress(NotFoundError):
        await resource.delete()
        async with asyncio.timeout(600):
            while True:
                await resource.refresh()
                await asyncio.sleep(1)
