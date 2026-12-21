import json
import httpx2
import pytest
from http import HTTPStatus
from fastapi import HTTPException
from src.utils import images
from collections.abc import Callable, AsyncIterator
from src.models.types import Image
from longlink.metadata import EnvironmentMetadata
from src.models.metadata import LongLinkMetadata


def mock_async_client(monkeypatch: pytest.MonkeyPatch, respond: Callable[[httpx2.Request], httpx2.Response]) -> None:
    """Patch image HTTP requests to use a deterministic registry transport."""
    # Keep real client construction and replace only outbound transport requests.
    transport = httpx2.MockTransport(respond)
    monkeypatch.setattr(httpx2.AsyncHTTPTransport, "handle_async_request", transport.handle_async_request)


@pytest.mark.parametrize(
    "manifest_headers",
    [pytest.param({"Docker-Content-Digest": "sha256:deadbeef"}, id="digest-header"), pytest.param({}, id="digest-reference-fallback")],
)
@pytest.mark.parametrize(
    "environment_label",
    [
        pytest.param('[{"name":"API_KEY","required":true}]', id="omitted-description"),
        pytest.param('[{"name":"API_KEY","required":true,"description":null}]', id="legacy-null-description"),
    ],
)
async def test_metadata_fetches_digest_image_references(
    monkeypatch: pytest.MonkeyPatch,
    manifest_headers: dict[str, str],
    environment_label: str,
) -> None:
    """Inspect public GHCR digest-pinned image references."""
    # Arrange
    image = "ghcr.io/longlink/dashboard@sha256:deadbeef"
    expected_metadata = LongLinkMetadata(
        image=Image(image),
        banner="https://example.com/banner.png",
        description="Demo app",
        environments=[EnvironmentMetadata(name="API_KEY", required=True)],
    )
    captured: list[httpx2.Request] = []

    def respond(request: httpx2.Request) -> httpx2.Response:
        """Capture GHCR requests and return the matching public image resource.

        Returns:
            The requested public pull token, image manifest, or labelled configuration response.

        """
        captured.append(request)
        if request.url.path == "/token":
            return httpx2.Response(200, json={"token": "pull-token"})
        if "/manifests/" in request.url.path:
            return httpx2.Response(200, json={"config": {"digest": "sha256:config"}}, headers=manifest_headers)

        # Return registry data through the actual HTTP response boundary.
        return httpx2.Response(
            200,
            json={
                "config": {
                    "Labels": {
                        "dev.longlink.banner": "https://example.com/banner.png",
                        "org.opencontainers.image.description": "Demo app",
                        "dev.longlink.environments": environment_label,
                    },
                },
            },
        )

    mock_async_client(monkeypatch, respond)

    # Act
    image_metadata = await images.required_metadata(Image(image))

    # Assert
    assert image_metadata == expected_metadata
    assert [str(request.url) for request in captured] == [
        "https://ghcr.io/token?service=ghcr.io&scope=repository%3Alonglink%2Fdashboard%3Apull",
        "https://ghcr.io/v2/longlink/dashboard/manifests/sha256:deadbeef",
        "https://ghcr.io/v2/longlink/dashboard/blobs/sha256:config",
    ]
    token_request, manifest_request, blob_request = captured
    assert "Authorization" not in token_request.headers
    assert manifest_request.headers["Accept"] == images.MANIFEST_ACCEPT
    assert manifest_request.headers["Authorization"] == "Bearer pull-token"
    assert blob_request.headers["Authorization"] == "Bearer pull-token"


@pytest.mark.parametrize(("field", "value"), [("key", "GET /api/tasks"), ("summary", "tasks")])
async def test_metadata_rejects_legacy_permission_catalog(monkeypatch: pytest.MonkeyPatch, field: str, value: str) -> None:
    """Reject old permission labels at the registry boundary before deployment."""

    # Arrange
    def respond(request: httpx2.Request) -> httpx2.Response:
        """Return a complete image with legacy endpoint metadata.

        Returns:
            The requested pull token, manifest, or configuration containing legacy permission labels.

        """
        if request.url.path == "/token":
            return httpx2.Response(200, json={"token": "pull-token"})
        if "/manifests/" in request.url.path:
            return httpx2.Response(200, json={"config": {"digest": "sha256:config"}})
        catalog = {"endpoints": [{"path": "/api/tasks", "method": "GET", "roles": ["read"], field: value}]}
        return httpx2.Response(200, json={"config": {"Labels": {"dev.longlink.permissions": json.dumps(catalog)}}})

    mock_async_client(monkeypatch, respond)

    # Act
    with pytest.raises(HTTPException) as error:
        await images.required_metadata(Image("ghcr.io/longlink/dashboard@sha256:deadbeef"))

    # Assert
    assert error.value.status_code == HTTPStatus.NOT_FOUND
    assert error.value.detail == "Image metadata not found"


async def test_metadata_rejects_mismatched_registry_digest(monkeypatch: pytest.MonkeyPatch) -> None:
    """Reject contradictory manifest digests before inspecting image config blobs."""
    # Arrange
    digest = f"sha256:{'a' * 64}"
    requested_paths: list[str] = []

    def respond(request: httpx2.Request) -> httpx2.Response:
        """Authenticate successfully and return a different valid manifest digest.

        Returns:
            A successful pull token or manifest response with the mismatched content digest.

        Raises:
            AssertionError: If digest rejection incorrectly proceeds to configuration retrieval.

        """
        # Record authentication and manifest requests while forbidding blob inspection.
        requested_paths.append(request.url.path)
        if request.url.path == "/token":
            return httpx2.Response(200, json={"token": "pull-token"})
        if request.url.path == f"/v2/longlink/dashboard/manifests/{digest}":
            assert request.headers["Authorization"] == "Bearer pull-token"
            return httpx2.Response(
                200,
                json={"config": {"digest": "sha256:config"}},
                headers={"Docker-Content-Digest": f"sha256:{'b' * 64}"},
            )

        # Stop inspection before reading metadata from the wrong immutable image.
        msg = "Mismatched registry digests must not fetch config blobs"
        raise AssertionError(msg)

    mock_async_client(monkeypatch, respond)

    # Act
    with pytest.raises(HTTPException, match=r"^404: Image metadata not found$"):
        await images.required_metadata(Image(f"ghcr.io/longlink/dashboard@{digest}"))

    # Assert
    assert requested_paths == ["/token", f"/v2/longlink/dashboard/manifests/{digest}"]


async def test_metadata_follows_config_blob_redirects(monkeypatch: pytest.MonkeyPatch) -> None:
    """Read image configuration after GHCR redirects the blob request."""

    # Arrange
    def respond(request: httpx2.Request) -> httpx2.Response:
        """Return a GHCR metadata sequence with a redirected config blob.

        Returns:
            The requested authentication, manifest, redirect, or final configuration response.

        """
        if request.url.path == "/token":
            return httpx2.Response(200, json={"token": "pull-token"})
        if "/manifests/" in request.url.path:
            return httpx2.Response(200, json={"config": {"digest": "sha256:config"}}, headers={"Docker-Content-Digest": "sha256:deadbeef"})
        if request.url.host == "ghcr.io":
            # Registry authentication must be present before the trusted CDN redirect.
            assert request.headers["Authorization"] == "Bearer pull-token"
            return httpx2.Response(307, headers={"Location": "https://pkg-containers.githubusercontent.com/config"})
        assert request.url == "https://pkg-containers.githubusercontent.com/config"
        assert "Authorization" not in request.headers
        return httpx2.Response(200, json={"config": {"Labels": {}}})

    mock_async_client(monkeypatch, respond)

    # Act
    image_metadata = await images.required_metadata(Image("ghcr.io/longlink/dashboard:latest"))

    # Assert
    assert image_metadata == LongLinkMetadata(image=Image("ghcr.io/longlink/dashboard@sha256:deadbeef"))


INVALID_METADATA_LENGTH_HEADERS = [
    pytest.param({"Content-Length": str(1024 * 1024 + 1)}, id="declared-oversize"),
    pytest.param({"Content-Length": "invalid"}, id="invalid-content-length"),
]


@pytest.mark.parametrize("headers", INVALID_METADATA_LENGTH_HEADERS)
async def test_registry_json_rejects_invalid_declared_response_sizes(headers: dict[str, str]) -> None:
    """Reject oversized or malformed declared lengths despite a valid JSON body."""

    # Arrange
    def respond(_request: httpx2.Request) -> httpx2.Response:
        """Return bounded JSON with an invalid declared length.

        Returns:
            An empty JSON object with the configured invalid Content-Length header.

        """
        return httpx2.Response(200, content=b"{}", headers=headers)

    # Act
    async with httpx2.AsyncClient(transport=httpx2.MockTransport(respond)) as client:
        result = await images.registry_json(client, "https://ghcr.io/config")

    # Assert
    assert result is None


async def test_registry_json_rejects_streamed_metadata_larger_than_limit() -> None:
    """Reject metadata that exceeds the limit without a declared content length."""

    # Arrange
    class OversizedStream(httpx2.AsyncByteStream):
        """Yield metadata exceeding the configured in-memory boundary."""

        async def __aiter__(self) -> AsyncIterator[bytes]:
            """Yield one oversized metadata chunk.

            Yields:
                A single chunk one byte larger than the registry metadata limit.

            """
            yield b"x" * (1024 * 1024 + 1)

        async def aclose(self) -> None:
            """Close the in-memory stream."""

    def respond(_request: httpx2.Request) -> httpx2.Response:
        """Return oversized metadata without a declared length.

        Returns:
            A successful response streaming oversized metadata without a Content-Length header.

        """
        return httpx2.Response(200, stream=OversizedStream())

    # Act
    async with httpx2.AsyncClient(transport=httpx2.MockTransport(respond)) as client:
        result = await images.registry_json(client, "https://ghcr.io/config")

    # Assert
    assert result is None


@pytest.mark.parametrize(
    ("responses", "expected_paths"),
    [
        pytest.param([httpx2.Response(503)], ["/token"], id="failed-token"),
        pytest.param([httpx2.Response(200, json=[])], ["/token"], id="invalid-token"),
        pytest.param([httpx2.Response(200, json={"token": ""})], ["/token"], id="empty-token"),
        pytest.param(
            [httpx2.Response(200, json={"token": "pull-token"}), httpx2.Response(503)],
            ["/token", "/v2/longlink/dashboard/manifests/latest"],
            # Failed manifests cannot provide a trusted config descriptor.
            id="failed-manifest",
        ),
        pytest.param(
            [httpx2.Response(200, json={"token": "pull-token"}), httpx2.Response(200, json={"config": {"digest": "sha256:config"}})],
            ["/token", "/v2/longlink/dashboard/manifests/latest"],
            id="missing-registry-digest",
        ),
        pytest.param(
            [
                httpx2.Response(200, json={"token": "pull-token"}),
                # Invalid config digests must stop inspection before blob fetching.
                httpx2.Response(200, json={"config": {"digest": "invalid"}}, headers={"Docker-Content-Digest": "sha256:deadbeef"}),
            ],
            ["/token", "/v2/longlink/dashboard/manifests/latest"],
            id="invalid-config",
        ),
        pytest.param(
            [
                httpx2.Response(200, json={"token": "pull-token"}),
                # A successful registry response can still omit the required config descriptor.
                httpx2.Response(200, json={}, headers={"Docker-Content-Digest": "sha256:deadbeef"}),
            ],
            ["/token", "/v2/longlink/dashboard/manifests/latest"],
            # A successful manifest response still requires a config descriptor.
            id="missing-manifest-config",
        ),
        pytest.param(
            [
                httpx2.Response(200, json={"token": "pull-token"}),
                httpx2.Response(200, json={"config": {"digest": "sha256:config"}}, headers={"Docker-Content-Digest": "sha256:deadbeef"}),
                httpx2.Response(503),
            ],
            ["/token", "/v2/longlink/dashboard/manifests/latest", "/v2/longlink/dashboard/blobs/sha256:config"],
            # Metadata lookup must fail when the selected image's config blob is unavailable.
            id="failed-config-blob",
        ),
    ],
)
async def test_metadata_stops_when_registry_responses_are_invalid(
    monkeypatch: pytest.MonkeyPatch,
    responses: list[httpx2.Response],
    expected_paths: list[str],
) -> None:
    """Reject missing metadata without requesting later registry resources after invalid responses."""
    # Arrange
    requested_paths: list[str] = []
    response_queue = responses.copy()

    def respond(request: httpx2.Request) -> httpx2.Response:
        """Return the configured invalid registry response.

        Returns:
            The next controlled invalid response in the request sequence.

        """
        requested_paths.append(request.url.path)
        return response_queue.pop(0)

    mock_async_client(monkeypatch, respond)

    # Act
    with pytest.raises(HTTPException, match=r"^404: Image metadata not found$"):
        await images.required_metadata(Image("ghcr.io/longlink/dashboard:latest"))

    # Assert
    assert requested_paths == expected_paths


async def test_metadata_accepts_config_without_labels(monkeypatch: pytest.MonkeyPatch) -> None:
    """Return digest metadata when an image config does not define labels."""

    # Arrange
    def respond(request: httpx2.Request) -> httpx2.Response:
        """Return a valid GHCR metadata sequence with unlabeled config data.

        Returns:
            The requested pull token, manifest, or configuration with no LongLink labels.

        """
        if request.url.path == "/token":
            return httpx2.Response(200, json={"token": "pull-token"})
        if "/manifests/" in request.url.path:
            return httpx2.Response(200, json={"config": {"digest": "sha256:config"}}, headers={"Docker-Content-Digest": "sha256:deadbeef"})
        return httpx2.Response(200, json={"config": {}})

    mock_async_client(monkeypatch, respond)

    # Act
    image_metadata = await images.required_metadata(Image("ghcr.io/longlink/dashboard:latest"))

    # Assert
    assert image_metadata == LongLinkMetadata(image=Image("ghcr.io/longlink/dashboard@sha256:deadbeef"))


@pytest.mark.parametrize(
    "config_blob",
    [
        pytest.param([], id="invalid-config-blob"),
        pytest.param({"config": []}, id="invalid-image-config"),
        pytest.param({"config": {"Labels": []}}, id="invalid-labels"),
        pytest.param({"config": {"Labels": {"org.opencontainers.image.description": 1}}}, id="invalid-label-value"),
        pytest.param({"config": {"Labels": {"dev.longlink.banner": "http://example.com/banner.png"}}}, id="http-banner"),
        pytest.param({"config": {"Labels": {"dev.longlink.banner": "https://user:pass@example.com/banner.png"}}}, id="credential-banner"),
        pytest.param({"config": {"Labels": {"dev.longlink.banner": "https://example.com/" + "a" * 2048}}}, id="oversized-banner"),
        pytest.param({"config": {"Labels": {"dev.longlink.banner": ""}}}, id="empty-banner"),
        pytest.param({"config": {"Labels": {"dev.longlink.environments": "not-json"}}}, id="invalid-environments-json"),
        # The environment declaration must be a list of typed entries.
        pytest.param({"config": {"Labels": {"dev.longlink.environments": "{}"}}}, id="invalid-environments-shape"),
        pytest.param(
            # Metadata entries must validate their individual field types too.
            {"config": {"Labels": {"dev.longlink.environments": '[{"name":"API_KEY","required":[]}]'}}},
            id="invalid-environment-entry",
        ),
    ],
)
async def test_metadata_rejects_malformed_config_metadata(monkeypatch: pytest.MonkeyPatch, config_blob: object) -> None:
    """Reject missing metadata when valid registry responses contain malformed config metadata."""
    # Arrange
    requested_paths: list[str] = []

    def respond(request: httpx2.Request) -> httpx2.Response:
        """Return valid authentication and manifest resources before malformed config data.

        Returns:
            The requested pull token or manifest, followed by the configured malformed image configuration.

        """
        requested_paths.append(request.url.path)
        if request.url.path == "/token":
            return httpx2.Response(200, json={"token": "pull-token"})
        if "/manifests/" in request.url.path:
            assert request.headers["Authorization"] == "Bearer pull-token"
            return httpx2.Response(200, json={"config": {"digest": "sha256:config"}}, headers={"Docker-Content-Digest": "sha256:deadbeef"})

        # Config blob requests retain registry authorization.
        assert request.headers["Authorization"] == "Bearer pull-token"

        # Return the image's actual config blob after manifest resolution.
        return httpx2.Response(200, json=config_blob)

    mock_async_client(monkeypatch, respond)

    # Act
    with pytest.raises(HTTPException, match=r"^404: Image metadata not found$"):
        await images.required_metadata(Image("ghcr.io/longlink/dashboard:latest"))

    # Assert
    assert requested_paths == ["/token", "/v2/longlink/dashboard/manifests/latest", "/v2/longlink/dashboard/blobs/sha256:config"]


@pytest.mark.parametrize(
    ("envs", "expected_missing"),
    [
        pytest.param({}, ["API_KEY"], id="missing"),
        pytest.param({"API_KEY": " "}, ["API_KEY"], id="blank"),
        pytest.param({"API_KEY": "configured"}, [], id="configured"),
    ],
)
def test_missing_envs_returns_required_unconfigured_values(envs: dict[str, str], expected_missing: list[str]) -> None:
    """Return required environment names whose supplied values are blank or absent."""
    # Arrange
    metadata = LongLinkMetadata(
        image=Image("ghcr.io/longlink/dashboard:latest"),
        environments=[EnvironmentMetadata(name="API_KEY", required=True)],
    )

    # Act
    missing = images.missing_envs(metadata, envs)

    # Assert
    assert missing == expected_missing


def test_missing_envs_sorts_reserved_and_unconfigured_requirements() -> None:
    """Return all required unavailable values in deterministic name order."""
    # Arrange
    metadata = LongLinkMetadata(
        image=Image("ghcr.io/longlink/dashboard:latest"),
        environments=[
            EnvironmentMetadata(name="ZEBRA", required=True),
            EnvironmentMetadata(name="LONGLINK_TOKEN", required=True),
            EnvironmentMetadata(name="ALPHA", required=False),
        ],
    )

    # Act
    missing = images.missing_envs(metadata, {"ZEBRA": "", "LONGLINK_TOKEN": "configured"})

    # Assert
    assert missing == ["LONGLINK_TOKEN", "ZEBRA"]


@pytest.mark.parametrize("registry", ["localhost:15001", "127.0.0.1:15000", "ghcr.io:443", "ghcr.io.evil", "GHCR.IO"])
async def test_registry_allowlist_is_exact(registry: str) -> None:
    """Reject alternate spellings and unsupported registries before networking."""
    with pytest.raises(HTTPException, match="403: Image registry is not allowed"):
        await images.required_metadata(Image(f"{registry}/sample:dev"))


@pytest.mark.parametrize(
    "index_type",
    ["application/vnd.oci.image.index.v1+json", "application/vnd.docker.distribution.manifest.list.v2+json"],
)
async def test_local_registry_selects_amd64_child_without_authentication(monkeypatch: pytest.MonkeyPatch, index_type: str) -> None:
    """Inspect the selected child, not an index or a different architecture's metadata."""
    paths: list[str] = []
    registry_port = 15000

    def respond(request: httpx2.Request) -> httpx2.Response:
        """Serve an index containing an arm64 entry before the intended amd64 manifest.

        Returns:
            The multi-platform index, selected manifest, or linux/amd64 configuration requested by inspection.

        """
        assert request.url.scheme == "http"
        assert request.url.host == "localhost"
        assert request.url.port == registry_port
        assert "Authorization" not in request.headers
        paths.append(request.url.path)
        if request.url.path.endswith("/dev"):
            # Keep the index digest separate from the selected platform manifest.
            return httpx2.Response(
                200,
                headers={"Docker-Content-Digest": "sha256:index"},
                json={
                    "mediaType": index_type,
                    "manifests": [
                        {"digest": "sha256:arm", "platform": {"os": "linux", "architecture": "arm64"}},
                        {"digest": "sha256:amd", "platform": {"os": "linux", "architecture": "amd64"}},
                    ],
                },
            )

        # Resolve the selected architecture's manifest before reading its config.
        if request.url.path.endswith("/sha256:amd"):
            return httpx2.Response(200, json={"config": {"digest": "sha256:config"}})

        # Read only the config selected by the accepted platform manifest.
        assert request.url.path.endswith("/blobs/sha256:config")
        return httpx2.Response(
            200,
            json={
                "os": "linux",
                "architecture": "amd64",
                "config": {"Labels": {"dev.longlink.environments": '[{"name":"NEW","required":true}]'}},
            },
        )

    mock_async_client(monkeypatch, respond)
    result = await images.required_metadata(Image(f"localhost:{registry_port}/sample:dev"))

    # Multi-platform inspection returns metadata from the selected immutable architecture image.
    assert result == LongLinkMetadata(
        image=Image(f"localhost:{registry_port}/sample@sha256:amd"),
        environments=[EnvironmentMetadata(name="NEW", required=True)],
    )

    # The real request sequence must follow index, selected manifest, then config blob.
    assert paths == ["/v2/sample/manifests/dev", "/v2/sample/manifests/sha256:amd", "/v2/sample/blobs/sha256:config"]


@pytest.mark.parametrize(
    "location",
    [
        "http://pkg-containers.githubusercontent.com/blob",
        "https://localhost/blob",
        "https://127.0.0.1/blob",
        "https://pkg-containers.githubusercontent.com.evil/blob",
        "https://pkg-containers.githubusercontent.com:444/blob",
        "https://user:password@pkg-containers.githubusercontent.com/blob",
        "//pkg-containers.githubusercontent.com/blob",
    ],
)
async def test_registry_rejects_arbitrary_blob_redirects(monkeypatch: pytest.MonkeyPatch, location: str) -> None:
    """Never follow redirects to arbitrary hosts, insecure transports, credentials, or ports."""

    def respond(request: httpx2.Request) -> httpx2.Response:
        """Return only resources on the allowed origin and reject any unexpected request.

        Returns:
            The controlled token, manifest, or blob redirect response on the allowed registry origin.

        """
        assert request.url.host == "ghcr.io"
        if request.url.path == "/token":
            return httpx2.Response(200, json={"token": "public-pull"})
        if "/manifests/" in request.url.path:
            return httpx2.Response(200, headers={"Docker-Content-Digest": "sha256:manifest"}, json={"config": {"digest": "sha256:config"}})
        return httpx2.Response(307, headers={"Location": location})

    # Redirect policy is enforced by real inspection against the controlled HTTP boundary.
    mock_async_client(monkeypatch, respond)

    # Invalid metadata must fail through the public image-inspection boundary.
    with pytest.raises(HTTPException, match=r"^404: Image metadata not found$"):
        await images.required_metadata(Image("ghcr.io/owner/sample:latest"))


@pytest.mark.parametrize("status", [401, 403])
async def test_registry_denial_is_explicit(monkeypatch: pytest.MonkeyPatch, status: int) -> None:
    """Distinguish denied anonymous registry access from absent metadata or an unchanged source."""
    mock_async_client(monkeypatch, lambda _request: httpx2.Response(status))
    with pytest.raises(HTTPException, match="403: Registry denied image access"):
        await images.required_metadata(Image("ghcr.io/owner/private:latest"))


@pytest.mark.parametrize("children", [[], [{"digest": "sha256:arm", "platform": {"os": "linux", "architecture": "arm64"}}]])
async def test_registry_rejects_indexes_without_supported_platform(monkeypatch: pytest.MonkeyPatch, children: list[object]) -> None:
    """Require an explicit linux/amd64 child without guessing a fallback architecture."""
    # Arrange
    requested_paths: list[str] = []

    def respond(request: httpx2.Request) -> httpx2.Response:
        """Record registry requests and return the unsupported image index.

        Returns:
            A successful image-index response containing the configured unsupported children.

        """
        requested_paths.append(request.url.path)
        return httpx2.Response(200, headers={"Docker-Content-Digest": "sha256:index"}, json={"manifests": children})

    mock_async_client(monkeypatch, respond)

    # Act
    with pytest.raises(HTTPException, match=r"^404: Image metadata not found$"):
        await images.required_metadata(Image("localhost:15000/sample:dev"))

    # Assert
    assert requested_paths == ["/v2/sample/manifests/dev"]
