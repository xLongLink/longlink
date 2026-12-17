import ssl
import httpx2
import pytest
import asyncio
from unittest.mock import AsyncMock
from src.kubernetes import gateway
from kubernetes.aio.dynamic import DynamicClient

READY_STATUS = {"observedGeneration": 3, "replicas": 2, "updatedReplicas": 2, "readyReplicas": 2, "availableReplicas": 2}
READY_DEPLOYMENT = {"metadata": {"generation": 3}, "spec": {"replicas": 2}, "status": READY_STATUS}


@pytest.mark.parametrize(
    ("rollout", "expected"),
    [
        pytest.param(READY_DEPLOYMENT, True, id="current"),
        pytest.param(READY_DEPLOYMENT | {"metadata": {}}, False, id="missing-generation"),
        pytest.param(READY_DEPLOYMENT | {"spec": {"replicas": None}}, False, id="missing-replicas"),
        pytest.param(READY_DEPLOYMENT | {"status": READY_STATUS | {"observedGeneration": 2}}, False, id="stale-generation"),
        pytest.param(READY_DEPLOYMENT | {"status": READY_STATUS | {"replicas": 1}}, False, id="pending-replicas"),
        # Partial rollouts cannot satisfy gateway readiness.
        pytest.param(READY_DEPLOYMENT | {"status": READY_STATUS | {"updatedReplicas": 1}}, False, id="stale-replicas"),
        pytest.param(READY_DEPLOYMENT | {"status": READY_STATUS | {"readyReplicas": 1}}, False, id="unready-replicas"),
        pytest.param(READY_DEPLOYMENT | {"status": READY_STATUS | {"availableReplicas": 1}}, False, id="unavailable-replicas"),
    ],
)
async def test_gateway_requires_current_replicas(
    observed_resources: list[tuple[str, str]],
    rollout: dict[str, object],
    *,
    expected: bool,
) -> None:
    """Require every requested replica to belong to the current Deployment generation."""
    # Arrange
    api = AsyncMock(spec=DynamicClient)
    api.get.side_effect = lambda resource, **_: {"data": {"contract": "1"}} if resource.kind == "ConfigMap" else rollout

    # Act and assert
    if expected:
        async with asyncio.timeout(1):
            await gateway.verify(api, "https://gateway.example")
        assert ("http", "ready") in observed_resources
    else:
        with pytest.raises(TimeoutError):
            async with asyncio.timeout(0.01):
                await gateway.verify(api, "https://gateway.example")
        assert ("http", "ready") not in observed_resources


@pytest.fixture
def observed_resources(monkeypatch: pytest.MonkeyPatch) -> list[tuple[str, str]]:
    """Expose read-only Kubernetes and HTTP boundaries to the real verifier.

    Returns:
        The mutable list recording observed resource kinds and names.

    """
    observed: list[tuple[str, str]] = []

    # Exercise the real HTTP client with only its network transport replaced.
    def respond(request: httpx2.Request) -> httpx2.Response:
        """Preserve endpoint TLS authority and Kourier's readiness vhost.

        Returns:
            A successful HTTP readiness response after checking the request destination.

        """
        # Inspect the actual request sent to the readiness endpoint.
        assert request.url == "https://gateway.example/ready"
        assert request.headers["Host"] == "internalkourier"
        observed.append(("http", "ready"))
        return httpx2.Response(200)

    transport = httpx2.MockTransport(respond)
    client = httpx2.AsyncClient

    def local_client(*, verify: ssl.SSLContext, trust_env: bool, timeout: float, follow_redirects: bool) -> httpx2.AsyncClient:
        """Require isolated HTTP configuration and certificate validation.

        Returns:
            The real HTTP client using the controlled readiness transport.

        """
        # Retain the verifier's transport-policy assertions before constructing its client.
        assert trust_env is False
        assert follow_redirects is False
        assert isinstance(verify, ssl.SSLContext)
        assert verify.verify_mode == ssl.CERT_REQUIRED
        return client(transport=transport, verify=verify, trust_env=trust_env, timeout=timeout, follow_redirects=follow_redirects)

    monkeypatch.setattr(gateway.httpx2, "AsyncClient", local_client)
    return observed


async def test_gateway_verifies_installed_controllers(observed_resources: list[tuple[str, str]]) -> None:
    """Observe installed controllers and verify HTTPS without any Kubernetes writes."""
    # Arrange
    api = AsyncMock(spec=DynamicClient)
    api.get.side_effect = lambda resource, **_: {"data": {"contract": "1"}} if resource.kind == "ConfigMap" else READY_DEPLOYMENT

    # Act
    await gateway.verify(api, "https://gateway.example")

    # Assert
    assert ("http", "ready") in observed_resources
    observed = [(call.kwargs["namespace"], call.kwargs["name"]) for call in api.get.await_args_list]
    assert ("longlink-system", "compute-release") in observed
    assert ("cnpg-system", "cnpg-controller-manager") in observed
    api.patch.assert_not_awaited()
    api.create.assert_not_awaited()
    api.delete.assert_not_awaited()


async def test_gateway_obeys_caller_deadline(observed_resources: list[tuple[str, str]]) -> None:
    """Cancel readiness observations at the caller's deadline without repairing infrastructure."""
    # Arrange a suspended Deployment read without stalling release metadata or allowing writes.
    interrupted = asyncio.Event()
    waiting = asyncio.Event()

    async def pending(_resource: object, *, namespace: str, name: str, **_kwargs: object) -> dict:
        """Block the controller response until cancellation.

        Returns:
            The release response before the blocked rollout.

        """
        observed_resources.append((namespace, name))
        if name == "controller":
            try:
                await waiting.wait()
            finally:
                interrupted.set()
        return {"data": {"contract": "1"}}

    api = AsyncMock(spec=DynamicClient)
    api.get.side_effect = pending

    # Keep a larger diagnostic deadline outside the caller-owned readiness deadline.
    async with asyncio.timeout(1):
        with pytest.raises(TimeoutError):
            async with asyncio.timeout(0.01):
                await gateway.verify(api, "https://gateway.example")

    # Assert that the deadline interrupted a read-only controller observation after the release read.
    assert interrupted.is_set()
    assert observed_resources == [("longlink-system", "compute-release"), ("knative-serving", "controller")]


async def test_gateway_rejects_contract_mismatch() -> None:
    """Reject Compute packages on an unsupported release contract."""
    # Arrange
    api = AsyncMock(spec=DynamicClient)
    api.get.return_value = {"data": {"contract": "2"}}

    # Act and assert
    with pytest.raises(ValueError, match="Compute package is incompatible"):
        await gateway.verify(api, "https://gateway.example")


def test_compute_package_keeps_gateway_tls_and_infrastructure_boundaries(rendered_chart: list[dict]) -> None:
    """Validate the actual external package's fixed infrastructure boundaries."""
    # Check the rendered production chart's infrastructure boundaries.
    documents = rendered_chart
    policies = {document["metadata"]["name"]: document for document in documents if document and document["kind"] == "NetworkPolicy"}
    assert "longlink-runtime-gateway" not in policies
    assert policies["longlink-gateway-boundary"]["spec"]["ingress"][1] == {"ports": [{"protocol": "TCP", "port": 8444}]}
    service = next(document for document in documents if document["kind"] == "Service" and document["metadata"]["name"] == "kourier")
    assert service["spec"]["ports"] == [{"name": "https", "port": 443, "targetPort": 8444}]
    assert service["spec"]["loadBalancerIP"] == "203.0.113.10"
    assert service["spec"]["loadBalancerSourceRanges"] == ["203.0.113.0/24"]
    assert any(document["kind"] == "Secret" and document["metadata"]["name"] == "longlink-gateway-tls" for document in documents)

    rustfs = next(document for document in documents if document["kind"] == "StatefulSet" and document["metadata"]["name"] == "rustfs")

    # RustFS keeps a stable single-instance StatefulSet identity.
    assert rustfs["spec"]["selector"] == {"matchLabels": {"app.kubernetes.io/name": "rustfs"}}
    assert rustfs["spec"]["replicas"] == 1

    container = rustfs["spec"]["template"]["spec"]["containers"][0]
    assert next(environment["value"] for environment in container["env"] if environment["name"] == "RUSTFS_VOLUMES") == "/data"
    assert container["envFrom"] == [{"secretRef": {"name": "longlink-rustfs"}}]

    mount = next(mount for mount in container["volumeMounts"] if mount["mountPath"] == "/data")
    claim = next(claim for claim in rustfs["spec"]["volumeClaimTemplates"] if claim["metadata"]["name"] == mount["name"])
    assert claim["spec"]["resources"]["requests"]["storage"]

    secret = next(document for document in documents if document["kind"] == "Secret" and document["metadata"]["name"] == "longlink-rustfs")
    assert set(secret["stringData"]) == {"RUSTFS_ACCESS_KEY", "RUSTFS_SECRET_KEY"}
