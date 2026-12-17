import pytest
import asyncio
import secrets
from aiohttp import web
from unittest.mock import AsyncMock
from aiohttp.test_utils import TestServer
from kubernetes.aio.client import ApiClient, Configuration
from kubernetes.aio.dynamic import DynamicClient
from src.kubernetes.forwarding import Service


async def test_private_tunnel_routes_to_ready_pod_and_closes_active_peers() -> None:
    """Forward binary traffic to a ready named port and release an active connection on exit."""
    # Arrange
    token = secrets.token_urlsafe(32)
    namespace = "/api/v1/namespaces/tenant"
    pod = {
        "metadata": {"name": "primary", "namespace": "tenant"},
        "spec": {"containers": [{"ports": [{"name": "postgres", "containerPort": 5433}]}]},
        "status": {"conditions": [{"type": "Ready", "status": "True"}]},
    }
    disconnected = asyncio.Event()

    def pods(request: web.Request) -> web.Response:
        """Expose an unready replica before the ready primary.

        Returns:
            The matching Pod list.

        """
        assert request.query["labelSelector"] == "role=primary"
        terminating = {**pod, "metadata": {"name": "old-primary", "deletionTimestamp": "2026-01-01T00:00:00Z"}}
        return web.json_response({"items": [{"metadata": {"name": "pending"}}, terminating, pod]})

    async def forward(request: web.Request) -> web.WebSocketResponse:
        """Echo one framed message and observe tunnel shutdown.

        Returns:
            The closed server WebSocket.

        """
        assert request.headers["Authorization"] == f"Bearer {token}"
        assert request.query["ports"] == "5433"
        socket = web.WebSocketResponse(protocols=("v4.channel.k8s.io",))
        await socket.prepare(request)
        for channel in (1, 0):
            await socket.send_bytes(bytes([channel]) + (5433).to_bytes(2, "little"))
        data = await socket.receive_bytes()
        assert data == b"\0\xffquery"
        await socket.send_bytes(b"\0\xffreply")
        await socket.receive()
        disconnected.set()
        return socket

    app = web.Application()
    document = {
        "metadata": {"name": "database-rw", "namespace": "tenant"},
        "spec": {"selector": {"role": "primary"}, "ports": [{"port": 5432, "targetPort": "postgres"}]},
    }
    app.router.add_get(f"{namespace}/services/database-rw", AsyncMock(return_value=web.json_response(document)))
    app.router.add_get(f"{namespace}/pods", AsyncMock(side_effect=pods))
    app.router.add_get(f"{namespace}/pods/primary/portforward", forward)
    async with asyncio.timeout(5), TestServer(app) as server:
        configuration = Configuration(host=str(server.make_url("")).rstrip("/"), api_key={"BearerToken": f"Bearer {token}"})
        async with ApiClient(configuration) as api:
            service = Service("database-rw", namespace="tenant", api=DynamicClient(api))

            # Act
            async with service.portforward(5432) as port:
                reader, writer = await asyncio.open_connection("127.0.0.1", port)
                writer.write(b"\xffquery")
                reply = await reader.readexactly(len(b"\xffreply"))

            # Assert
            assert reply == b"\xffreply"
            assert await reader.read() == b""
            writer.close()
            await writer.wait_closed()
            await disconnected.wait()
            with pytest.raises(ConnectionRefusedError):
                await asyncio.open_connection("127.0.0.1", port)
