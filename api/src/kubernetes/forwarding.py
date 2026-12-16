import asyncio
from typing import cast
from aiohttp import WSMsgType, ClientError, ClientWebSocketResponse
from contextlib import suppress, asynccontextmanager
from collections.abc import AsyncGenerator
from kubernetes.aio.client import CoreV1Api
from kubernetes.aio.stream import WsApiClient
from src.kubernetes.resources import Pod, Manifest
from kubernetes.aio.dynamic.resource import Resource


async def _upload(reader: asyncio.StreamReader, socket: ClientWebSocketResponse) -> None:
    """Send local bytes on the data channel."""
    while data := await reader.read(65536):
        await socket.send_bytes(b"\x00" + data)


async def _download(socket: ClientWebSocketResponse, writer: asyncio.StreamWriter, port: int) -> None:
    """Consume the port announcement on each channel before relaying data.

    Raises:
        ConnectionError: If the server rejects forwarding or sends an invalid frame.

    """
    pending = {0, 1}
    async for message in socket:
        if message.type != WSMsgType.BINARY or not message.data:
            msg = "Invalid Kubernetes forwarding frame"
            raise ConnectionError(msg)
        channel, data = message.data[0], message.data[1:]
        if channel in pending:
            if data != port.to_bytes(2, "little"):
                msg = "Unexpected Kubernetes forwarding port"
                raise ConnectionError(msg)
            pending.remove(channel)
        elif channel == 0:
            writer.write(data)
            await writer.drain()
        else:
            msg = "Kubernetes port forwarding failed"
            raise ConnectionError(msg)


async def _bridge(reader: asyncio.StreamReader, writer: asyncio.StreamWriter, socket: ClientWebSocketResponse, port: int) -> None:
    """Stop both halves of the connection when either peer disconnects."""
    transfers = (asyncio.create_task(_upload(reader, socket)), asyncio.create_task(_download(socket, writer, port)))
    try:
        await asyncio.wait(transfers, return_when=asyncio.FIRST_COMPLETED)
    finally:
        for transfer in transfers:
            transfer.cancel()
        await asyncio.gather(*transfers, return_exceptions=True)


class Service(Manifest):
    """Forward private service traffic to a ready backing Pod."""

    resource = Resource(prefix="api", api_version="v1", kind="Service", name="services", namespaced=True)

    async def _target(self, port: int) -> tuple[str, int]:
        """Resolve the Service selector and target port.

        Returns:
            A ready Pod name and its container port.

        Raises:
            ConnectionError: If the Service has no matching ready endpoint.

        """
        selector = self.spec.get("selector")
        target = next((entry.get("targetPort", port) for entry in self.spec["ports"] if entry["port"] == port), None)
        if selector and target is not None:
            labels = ",".join(f"{key}={value}" for key, value in selector.items())
            async for pod in Pod.list(api=self.api, namespace=self.metadata["namespace"], label_selector=labels):
                conditions = pod.raw.get("status", {}).get("conditions", [])
                if pod.metadata.get("deletionTimestamp") or not any(c["type"] == "Ready" and c["status"] == "True" for c in conditions):
                    continue
                if isinstance(target, int):
                    return pod.name, target
                for container in pod.spec["containers"]:
                    for entry in container.get("ports", []):
                        if entry.get("name") == target:
                            return pod.name, entry["containerPort"]
        msg = "Kubernetes Service has no ready forwarding endpoint"
        raise ConnectionError(msg)

    @asynccontextmanager
    async def portforward(self, port: int) -> AsyncGenerator[int]:
        """Own a loopback listener and one Kubernetes WebSocket per local connection.

        Yields:
            The ephemeral local port.

        """
        await self.refresh()
        pod, target = await self._target(port)
        connections: set[asyncio.Task[None]] = set()

        async def relay(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
            try:
                stream = await core.connect_get_namespaced_pod_portforward_without_preload_content(
                    pod,
                    self.metadata["namespace"],
                    ports=str(target),
                )
                async with stream as socket:
                    await _bridge(reader, writer, cast("ClientWebSocketResponse", socket), target)
            except (ClientError, OSError):
                # A failed remote connection must close only its local peer.
                return
            finally:
                writer.close()
                with suppress(OSError):
                    await writer.wait_closed()

        def accept(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
            task = asyncio.create_task(relay(reader, writer))
            connections.add(task)
            task.add_done_callback(connections.discard)

        async with WsApiClient(self.api.configuration) as transport:
            core = CoreV1Api(transport)
            server = await asyncio.start_server(accept, "127.0.0.1", 0)
            async with server:
                try:
                    yield server.sockets[0].getsockname()[1]
                finally:
                    server.close()
                    for task in connections:
                        task.cancel()
                    await asyncio.gather(*connections, return_exceptions=True)
