import httpx
import pytest
import asyncio
import secrets
from uuid import uuid4
from typing import cast
from contextlib import asynccontextmanager
from kr8s.asyncio import Api
from unittest.mock import Mock
from src.kubernetes import client as kubernetes_client
from src.kubernetes import databases
from collections.abc import AsyncGenerator
from src.database.models.organizations import Organization


def test_kubernetes_api_borrows_lazy_loop_local_factory_client(monkeypatch: pytest.MonkeyPatch) -> None:
    """Share real factory clients within each loop without network I/O or cross-loop reuse."""
    # Arrange
    credential = secrets.token_urlsafe(32)
    kubeconfig = {
        "apiVersion": "v1",
        "clusters": [{"name": "test", "cluster": {"server": "https://cluster.example"}}],
        "contexts": [{"name": "test", "context": {"cluster": "test", "user": "test"}}],
        "current-context": "test",
        "users": [{"name": "test", "user": {"token": credential}}],
    }

    async def version(_api: Api) -> dict[str, str]:
        """Replace only the external Kubernetes version endpoint.

        Returns:
            A fixed Kubernetes version discovery payload.

        """
        return {"gitVersion": "v1.35.0"}

    monkeypatch.setattr(Api, "async_version", version)
    transport = Mock(side_effect=AssertionError("Borrowing a Kubernetes client must not construct an HTTP transport"))
    monkeypatch.setattr(httpx, "AsyncClient", transport)

    async def borrow() -> Api:
        """Borrow concurrently and release ownership before this event loop shuts down.

        Returns:
            The shared loop-local API client after concurrent borrowers agree.

        """
        # Act
        try:
            first, second, third = await asyncio.gather(
                kubernetes_client.api(kubeconfig),
                kubernetes_client.api(kubeconfig),
                kubernetes_client.api(kubeconfig),
            )
            repeated = await kubernetes_client.api(kubeconfig)

            # Assert
            assert first is second is third is repeated
            assert first.auth.server == "https://cluster.example"
            assert first.auth.token == credential
            transport.assert_not_called()
            return first
        finally:
            # Release this test loop's acquired client through the Platform lifespan owner.
            await kubernetes_client.dispose_clients()

    # Act
    with asyncio.Runner() as first_runner, asyncio.Runner() as second_runner:
        first_loop = first_runner.run(borrow())
        second_loop = second_runner.run(borrow())

    # Assert
    assert first_loop is not second_loop


@pytest.mark.parametrize("metadata", [None, {"uid": ""}, {"uid": 123}])
async def test_cluster_uid_rejects_unavailable_namespace_identity(monkeypatch: pytest.MonkeyPatch, metadata: object) -> None:
    """Reject a cluster whose system Namespace has no usable stable UID."""

    # Arrange
    class SystemNamespace:
        """Provide a namespace with the configured API metadata."""

        def __init__(self, name: str, **_kwargs: object) -> None:
            """Validate that the cluster identity comes from kube-system."""
            assert name == "kube-system"
            self.raw = {"metadata": metadata}

        async def refresh(self) -> None:
            """Return the configured namespace metadata."""

    monkeypatch.setattr(kubernetes_client, "Namespace", SystemNamespace)

    # Act and assert
    with pytest.raises(RuntimeError, match="Kubernetes cluster identity is unavailable"):
        await kubernetes_client.cluster_uid(cast("Api", object()))


async def test_kubernetes_clients_leave_shared_http_session_to_lifespan(monkeypatch: pytest.MonkeyPatch) -> None:
    """Close operation-local tunnels without disrupting another borrower, then dispose the shared transport once."""
    # Arrange
    closed: list[str] = []

    class Session:
        """Record asynchronous HTTP session closure."""

        @staticmethod
        async def aclose() -> None:
            """Record one session closure."""
            # Record closure after dependent tunnels have finished cleanup.
            closed.append("http")

    class Api:
        """Expose the kr8s session retained by the client."""

        _session = Session()

    api = Api()

    class Service:
        """Provide a tunnel while borrowing the shared Kubernetes API."""

        def __init__(self, name: str, *, namespace: str, api: Api) -> None:
            """Accept the database Service lookup."""

        async def refresh(self) -> None:
            """Accept the database Service refresh."""

        @staticmethod
        @asynccontextmanager
        async def portforward(_port: int, **_kwargs: object) -> AsyncGenerator[int]:
            """Record tunnel cleanup before lifespan transport disposal.

            Yields:
                The local PostgreSQL port while recording tunnel entry and exit.

            """
            try:
                yield 15432
            finally:
                closed.append("tunnel")

    async def create_api(**_kwargs: object) -> Api:
        """Share the same API between borrowers, matching the kr8s factory.

        Returns:
            The shared test API instance.

        """
        return api

    monkeypatch.setattr(kubernetes_client.kr8s.asyncio, "api", create_api)
    monkeypatch.setattr(databases, "Service", Service)
    kubernetes = await kubernetes_client.api({"apiVersion": "v1"})
    assert await kubernetes_client.api({"apiVersion": "v1"}) is api

    organization = Organization(name="test", compute_id=uuid4())

    # Act
    async with databases.connection(organization, kubernetes, ca_certificate="test-database-ca"):
        assert closed == []

    # Assert
    assert closed == ["tunnel"]
    assert await kubernetes_client.api({"apiVersion": "v1"}) is api

    # Shut down only after both borrowers have finished, then repeat disposal to check idempotency.
    await kubernetes_client.dispose_clients()
    await kubernetes_client.dispose_clients()
    assert closed == ["tunnel", "http"]
