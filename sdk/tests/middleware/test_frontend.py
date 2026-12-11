import gzip
import pytest
from http import HTTPStatus
from fastapi import FastAPI
from starlette.types import Send, Scope, Message, Receive
from fastapi.responses import Response
from fastapi.testclient import TestClient
from longlink.middleware.frontend import FrontendMiddleware, accepts_gzip


def create_text_app(headers: dict[str, str], path: str = "/text", media_type: str = "text/plain") -> FastAPI:
    """Create a frontend application serving one eligible text response.

    Returns
    -------
    FastAPI
        Application serving the selected response through the frontend middleware.

    """
    # Configure the response representation used by compression tests.
    app = FastAPI()

    @app.get(path)
    def get_text() -> Response:
        """Return a compressible text representation.

        Returns
        -------
        Response
            Text payload with the selected media type and headers.

        """
        return Response("x" * 1000, media_type=media_type, headers=headers)

    app.add_middleware(FrontendMiddleware)
    return app


@pytest.mark.parametrize(
    ("header", "expected"),
    [
        ("gzip;q=0, *;q=1", False),
        ("br;q=1, *;q=1", True),
        # Encoding names are case-insensitive, but quality values must parse correctly.
        pytest.param("GZip", True, id="case-insensitive"),
        pytest.param("gzip;q=invalid", False, id="invalid-quality"),
        pytest.param("gzip;q=1.1", False, id="out-of-range-quality"),
        pytest.param("gzip; level=6", True, id="non-quality-parameter"),
        pytest.param("*;q=0", False, id="zero-wildcard-quality"),
        pytest.param("", False, id="missing-header"),
    ],
)
def test_accepts_gzip_interprets_encoding_quality_values(header: str, *, expected: bool) -> None:
    """Honor valid gzip and wildcard quality values while rejecting invalid values."""
    assert accepts_gzip(header) is expected


@pytest.mark.parametrize(
    ("accept_encoding", "expected_content_encoding"),
    [pytest.param("gzip", "gzip", id="gzip"), pytest.param("identity", None, id="identity")],
)
def test_frontend_middleware_varies_eligible_text_representations(accept_encoding: str, expected_content_encoding: str | None) -> None:
    """Keep gzip and identity text representations separately cacheable."""
    # Arrange
    app = create_text_app({"etag": '"text-v1"', "vary": "Origin"})
    client = TestClient(app)

    # Act
    with client:
        response = client.get("/text", headers={"accept-encoding": accept_encoding})

    # Assert
    assert response.status_code == HTTPStatus.OK
    assert response.content == b"x" * 1000
    assert response.headers.get("content-encoding") == expected_content_encoding
    assert response.headers["etag"] == 'W/"text-v1"'
    assert response.headers["vary"] == "Origin, Accept-Encoding"


def test_frontend_middleware_preserves_identity_representation_for_range_requests() -> None:
    """Keep byte-range responses uncompressed with their original validator."""
    # Arrange
    app = create_text_app({"cache-control": "private", "etag": '"text-v1"'})
    client = TestClient(app)

    # Act
    with client:
        response = client.get("/text", headers={"accept-encoding": "gzip", "range": "bytes=0-99"})

    # Assert
    assert "content-encoding" not in response.headers
    assert response.headers["etag"] == '"text-v1"'
    assert response.headers["cache-control"] == "private"


def test_frontend_middleware_preserves_incompressible_asset_representation() -> None:
    """Keep incompressible assets out of encoding negotiation."""
    # Arrange
    app = create_text_app({"etag": '"image-v1"'}, path="/assets/logo.png", media_type="image/png")
    client = TestClient(app)

    # Act
    with client:
        response = client.get("/assets/logo.png", headers={"accept-encoding": "gzip"})

    # Assert
    assert response.content == b"x" * 1000
    assert "content-encoding" not in response.headers
    assert "vary" not in response.headers
    assert response.headers["etag"] == '"image-v1"'


def test_frontend_middleware_preserves_precompressed_text_representation() -> None:
    """Avoid double compression while retaining cache negotiation for encoded text."""
    # Arrange
    app = FastAPI()

    @app.get("/text")
    def get_text() -> Response:
        """Return a pre-compressed text representation.

        Returns
        -------
        Response
            Gzip-encoded payload carrying its original encoding and entity tag.

        """
        return Response(gzip.compress(b"x" * 1000), media_type="text/plain", headers={"content-encoding": "gzip", "etag": '"text-v1"'})

    app.add_middleware(FrontendMiddleware)
    client = TestClient(app)

    # Act
    with client:
        response = client.get("/text", headers={"accept-encoding": "gzip"})

    # Assert
    assert response.status_code == HTTPStatus.OK
    assert response.content == b"x" * 1000
    assert response.headers["content-encoding"] == "gzip"
    assert response.headers["etag"] == 'W/"text-v1"'
    assert response.headers["vary"] == "Accept-Encoding"


async def test_frontend_middleware_passes_websocket_scopes_through_unchanged() -> None:
    """Leave non-HTTP ASGI scopes outside frontend response policy handling."""
    # Arrange
    received_scopes: list[Scope] = []

    async def application(scope: Scope, _receive: Receive, _send: Send) -> None:
        """Record the scope received by the wrapped ASGI application."""
        received_scopes.append(scope)

    scope: Scope = {"type": "websocket", "path": "/events", "headers": []}
    middleware = FrontendMiddleware(application)

    async def receive() -> Message:
        """Provide one unused WebSocket receive callable.

        Returns
        -------
        Message
            WebSocket disconnect event.

        """
        return {"type": "websocket.disconnect"}

    async def send(_message: Message) -> None:
        """Provide one unused WebSocket send callable."""

    # Act
    await middleware(scope, receive, send)

    # Assert
    assert received_scopes == [scope]
    assert received_scopes[0] is scope


@pytest.mark.parametrize(
    ("path", "media_type", "status_code", "expected_cache_control"),
    [
        pytest.param("/dashboard", "text/html", 200, "no-cache", id="html"),
        pytest.param("/dashboard", "text/html", 206, "no-cache", id="partial-html"),
        pytest.param("/dashboard", "text/html", 404, None, id="missing-html"),
        pytest.param("/_longlink/assets/app-abcdef12.js", "text/javascript", 200, "public, max-age=31536000, immutable", id="hashed-asset"),
        pytest.param(
            "/_longlink/assets/app-abcdef12.js",
            "text/javascript",
            304,
            "public, max-age=31536000, immutable",
            id="not-modified-asset",
        ),
        pytest.param("/_longlink/assets/app.js", "text/javascript", 200, "no-cache", id="unhashed-asset"),
        pytest.param("/_longlink/assets/app-abcdef12.js", "text/javascript", 302, "no-cache", id="redirected-asset"),
        # Failed asset requests must not inherit immutable caching.
        pytest.param("/_longlink/assets/app-abcdef12.js", "text/javascript", 404, "no-store", id="missing-hashed-asset"),
        pytest.param("/favicon.ico", "image/x-icon", 200, "public, max-age=86400", id="favicon"),
    ],
)
def test_frontend_middleware_applies_default_cache_policy(
    path: str,
    media_type: str,
    status_code: int,
    expected_cache_control: str | None,
) -> None:
    """Apply cache defaults according to the frontend resource type."""
    # Arrange
    app = FastAPI()

    @app.get(path)
    def get_resource() -> Response:
        """Return a frontend resource without an explicit cache policy.

        Returns
        -------
        Response
            Resource with the scenario's media type and status but no cache-control header.

        """
        return Response("content", media_type=media_type, status_code=status_code)

    app.add_middleware(FrontendMiddleware)
    client = TestClient(app)

    # Act
    with client:
        response = client.get(path, headers={})

    # Assert
    assert response.status_code == status_code
    assert response.headers.get("cache-control") == expected_cache_control
