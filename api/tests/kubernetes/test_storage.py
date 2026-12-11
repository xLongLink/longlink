import httpx2
import pytest
import secrets
from http import HTTPStatus
from uuid import uuid4
from types import SimpleNamespace
from typing import Self
from datetime import timedelta
from contextlib import asynccontextmanager
from http.client import HTTPS_PORT
from kr8s.asyncio import Api
from unittest.mock import create_autospec
from src.kubernetes import storage
from tests.conftest import RUSTFS_ADMIN_PORT, kubernetes_client
from collections.abc import AsyncGenerator

NGINX_UNPRIVILEGED_UID = 101


@pytest.mark.parametrize(("data", "error"), [(None, TypeError), ({}, ValueError)])
async def test_controller_credentials_rejects_malformed_secret(
    monkeypatch: pytest.MonkeyPatch,
    data: object,
    error: type[Exception],
) -> None:
    """Reject malformed chart credentials before storage administration."""

    # Arrange
    def refresh(secret: storage.Secret) -> None:
        """Supply the observed Secret without contacting Kubernetes."""
        secret.raw["data"] = data

    monkeypatch.setattr(storage.Secret, "refresh", create_autospec(storage.Secret.refresh, side_effect=refresh))

    # Act / Assert
    with pytest.raises(error, match="must contain RUSTFS credentials"):
        await storage.Storage.controller_credentials(kubernetes_client())


@pytest.fixture
def storage_compute() -> SimpleNamespace:
    """Supply the same public S3 connection settings to each storage test.

    Returns:
        The storage endpoint, controller credentials, and optional CA settings.

    """
    return SimpleNamespace(
        storage_endpoint="https://public-storage.example",
        storage_access_key="controller",
        storage_secret_key=secrets.token_urlsafe(32),
        storage_certificate=None,
    )


@pytest.fixture
def storage_cluster(monkeypatch: pytest.MonkeyPatch) -> object:
    """Replace the Service boundary while retaining storage tunnel ownership.

    Returns:
        The opaque API instance used by the controlled Service boundary.

    """
    clients: list[httpx2.AsyncClient] = []
    api = object()

    class Client(httpx2.AsyncClient):
        async def __aenter__(self) -> Self:
            """Observe HTTP lifetime inside the real tunnel scope.

            Returns:
                The entered real HTTP client.

            """
            clients.append(self)
            return await super().__aenter__()

    class Service:
        def __init__(self, name: str, *, namespace: str, api: Api) -> None:
            """Require the private RustFS service rather than its public proxy."""
            assert name == "rustfs-svc"
            assert namespace == "rustfs"
            self.api = api
            self.refreshed = False

        async def refresh(self) -> None:
            """Refresh the service before selecting a forwarding target."""
            assert self.api is api
            self.refreshed = True

        @asynccontextmanager
        async def portforward(self, port: int, *, local_port: str) -> AsyncGenerator[int, None]:
            """Require automatic local allocation and HTTP cleanup before release.

            Yields:
                The controlled local RustFS administration port 19000.

            """
            assert self.refreshed
            assert port == RUSTFS_ADMIN_PORT
            assert local_port == "auto"
            try:
                yield 19000
            finally:
                assert clients
                assert all(client.is_closed for client in clients)

    monkeypatch.setattr(storage, "Service", Service)
    monkeypatch.setattr(storage.httpx2, "AsyncClient", Client)
    return api


async def test_storage_administration_uses_cluster_tunnel(
    monkeypatch: pytest.MonkeyPatch,
    storage_compute: SimpleNamespace,
    storage_cluster: object,
) -> None:
    """Sign admin requests for the loopback tunnel, not the public S3 endpoint."""
    # Supply a real RustFS HTTP client with only its network transport replaced.
    requests: list[httpx2.Request] = []

    def respond(request: httpx2.Request) -> httpx2.Response:
        """Observe the destination and signed admin request at the HTTP boundary.

        Returns:
            A successful empty JSON administration response.

        """
        requests.append(request)
        assert timedelta(seconds=request.extensions["timeout"]["read"]) == timedelta(seconds=30)
        return httpx2.Response(200, json={})

    transport = httpx2.MockTransport(respond)
    monkeypatch.setattr(httpx2.AsyncHTTPTransport, "handle_async_request", transport.handle_async_request)
    target = storage.Storage(storage_compute, storage_cluster)  # type: ignore[arg-type]

    # A legitimate controller operation succeeds without sending admin traffic to the public endpoint.
    solution = uuid4()
    credentials = await target.service_account(uuid4(), solution)

    assert credentials.access_key == f"solution-{solution.hex}"
    assert len(requests) == 1
    assert requests[0].url == "http://127.0.0.1:19000/rustfs/admin/v3/add-service-account"
    assert requests[0].headers["Authorization"].startswith("AWS4-HMAC-SHA256 Credential=controller/")


@pytest.mark.parametrize("status", [200, 503], ids=["ready", "unavailable"])
async def test_storage_registration_checks_remote_tunnel(
    monkeypatch: pytest.MonkeyPatch,
    status: int,
    storage_compute: SimpleNamespace,
    storage_cluster: object,
) -> None:
    """Verify public S3 credentials before exercising the tunneled readiness connection."""
    # Replace only the S3 transport boundary, retaining the real connection and TLS configuration.
    observations: list[str] = []

    class Buckets:
        """Expose the read-only S3 credential check."""

        @staticmethod
        async def list_buckets() -> None:
            """Record successful public credential verification."""
            observations.append("credentials")

    class Session:
        """Observe the real S3 client's public endpoint and transport lifetime."""

        @staticmethod
        @asynccontextmanager
        async def create_client(service: str, **kwargs: object) -> AsyncGenerator[Buckets, None]:
            """Require TLS verification and release the S3 client before readiness.

            Yields:
                The controlled bucket client while recording transport lifetime.

            """
            # Preserve public endpoint, credential, and TLS checks at the external boundary.
            assert service == "s3"
            assert kwargs["endpoint_url"] == storage_compute.storage_endpoint
            assert kwargs["aws_access_key_id"] == storage_compute.storage_access_key
            assert kwargs["aws_secret_access_key"] == storage_compute.storage_secret_key
            assert kwargs["verify"] is True
            try:
                yield Buckets()
            finally:
                observations.append("closed")

    # Replace the transport boundary while exercising real storage ownership.
    monkeypatch.setattr(storage.s3.aiobotocore.session, "get_session", Session)

    # kr8s opens its remote connection only after the first local HTTP request.
    requests: list[httpx2.Request] = []

    def respond(request: httpx2.Request) -> httpx2.Response:
        """Return the RustFS readiness response over the substituted transport.

        Returns:
            An HTTP response with the configured readiness status.

        """
        assert observations == ["credentials", "closed"]
        requests.append(request)
        return httpx2.Response(status)

    client = httpx2.AsyncClient
    transport = httpx2.MockTransport(respond)

    def local_client(*, trust_env: bool, timeout: float, follow_redirects: bool) -> httpx2.AsyncClient:
        """Exercise real HTTP request handling without opening a cluster connection.

        Returns:
            The real HTTP client using the controlled readiness transport.

        """
        assert trust_env is False
        assert timedelta(seconds=timeout) == timedelta(seconds=5)
        assert follow_redirects is False
        return client(transport=transport, trust_env=trust_env, timeout=timeout, follow_redirects=follow_redirects)

    monkeypatch.setattr(storage.httpx2, "AsyncClient", local_client)
    target = storage.Storage(storage_compute, storage_cluster)  # type: ignore[arg-type]

    # Storage verification accepts only a successful readiness response.
    if status == HTTPStatus.OK:
        await target.verify()
    else:
        with pytest.raises(httpx2.HTTPStatusError):
            await target.verify()
    assert [request.url for request in requests] == [httpx2.URL("http://127.0.0.1:19000/health/ready")]


def test_storage_proxy_denies_admin_routes_but_keeps_s3(rendered_chart: list[dict]) -> None:
    """Render the hardened TLS proxy with an admin deny before its S3 fallback."""
    # Check the chart's fixed storage proxy configuration.
    resources = rendered_chart
    config = next(
        item["data"]["default.conf"]
        for item in resources
        if item and item.get("kind") == "ConfigMap" and item["metadata"]["name"] == "longlink-storage-proxy"
    )

    assert "location ^~ /rustfs/admin {\n        return 404;" in config
    assert "location / {\n        proxy_pass http://rustfs-svc.rustfs.svc.cluster.local:9000;" in config

    # Keep the pinned TLS endpoint unprivileged without changing the public Service port.
    deployment = next(
        item for item in resources if item and item.get("kind") == "Deployment" and item["metadata"]["name"] == "longlink-storage"
    )
    pod = deployment["spec"]["template"]["spec"]
    container = pod["containers"][0]
    assert "@sha256:" in container["image"]
    assert pod["automountServiceAccountToken"] is False
    assert pod["securityContext"]["runAsNonRoot"] is True
    assert pod["securityContext"]["runAsUser"] == NGINX_UNPRIVILEGED_UID
    assert pod["securityContext"]["seccompProfile"]["type"] == "RuntimeDefault"

    # Storage containers retain the hardened runtime security policy.
    assert container["securityContext"]["allowPrivilegeEscalation"] is False
    assert container["securityContext"]["readOnlyRootFilesystem"] is True
    assert container["securityContext"]["capabilities"]["drop"] == ["ALL"]
    assert container["resources"]["requests"]
    assert container["resources"]["limits"]
    assert container["ports"] == [{"containerPort": 8443, "name": "https"}]
    assert "listen 8443 ssl;" in config
    service = next(item for item in resources if item and item.get("kind") == "Service" and item["metadata"]["name"] == "longlink-storage")
    assert service["spec"]["ports"][0]["port"] == HTTPS_PORT
    assert service["spec"]["ports"][0]["targetPort"] == "https"
