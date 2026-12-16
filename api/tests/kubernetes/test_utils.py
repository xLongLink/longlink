import pytest
from http import HTTPStatus
from aiohttp import web
from aiohttp.test_utils import TestServer
from src.kubernetes.utils import apply
from kubernetes.aio.client import ApiClient, Configuration
from kubernetes.aio.dynamic import DynamicClient
from src.kubernetes.resources import ClusterResource
from kubernetes.aio.client.exceptions import ApiException


@pytest.mark.parametrize("status", [200, 404, 403])
async def test_apply_creates_only_missing_resources(status: int) -> None:
    """Repair drift with a merge patch and only bootstrap a missing cluster."""
    # Arrange
    collection = "/apis/postgresql.cnpg.io/v1/namespaces/tenant/clusters"
    manifest = {"metadata": {"name": "database", "namespace": "tenant"}, "spec": {"instances": 1}}
    writes = []

    async def handle(request: web.Request) -> web.Response:
        """Record writes at the API boundary.

        Returns:
            The configured patch result or successful creation.

        """
        writes.append((request.method, request.path, request.content_type, await request.json()))
        return web.json_response({}, status=status if request.method == "PATCH" else 201)

    app = web.Application()
    app.router.add_route("*", "/{path:.*}", handle)
    async with TestServer(app) as server:
        configuration = Configuration(host=str(server.make_url("")).rstrip("/"))
        async with ApiClient(configuration) as api:
            cluster = ClusterResource(manifest, api=DynamicClient(api))

            # Act
            if status == HTTPStatus.FORBIDDEN:
                with pytest.raises(ApiException):
                    await apply(cluster)
            else:
                await apply(cluster)

    # Assert
    expected = [("PATCH", f"{collection}/database", "application/merge-patch+json", manifest)]
    if status == HTTPStatus.NOT_FOUND:
        expected.append(("POST", collection, "application/json", manifest))
    assert writes == expected
