import pytest
from http import HTTPStatus
from fastapi import FastAPI, Response
from src.frontend import FrontendMiddleware
from fastapi.testclient import TestClient

BODY = "LongLink " * 200
ETAG = '"v1"'


def frontend_client() -> TestClient:
    """Serve compressible responses whose headers depend on the requested path.

    Returns
    -------
    TestClient
        A client for an application wrapped in the frontend middleware.

    """
    app = FastAPI()

    @app.get("/{path:path}")
    def respond(path: str) -> Response:
        """Return one representative frontend response.

        Returns
        -------
        Response
            The document, missing page, explicit cache policy, or file for the path.

        """
        if path == "missing":
            return Response(BODY, status_code=HTTPStatus.NOT_FOUND, media_type="text/html")
        if path == "explicit":
            return Response(BODY, media_type="text/html", headers={"cache-control": "private, max-age=60"})
        return Response(BODY, media_type="text/html" if path == "page" else "application/octet-stream", headers={"etag": ETAG})

    app.add_middleware(FrontendMiddleware)
    return TestClient(app)


@pytest.mark.parametrize(
    ("accept_encoding", "compressed"),
    [
        ("gzip", True),
        ("br, gzip;q=0.5", True),
        ("*", True),
        ("identity", False),
        ("gzip;q=0", False),
        ("gzip;q=0, *", False),
        ("*;q=0", False),
        ("gzip;q=high", False),
        ("gzip;q=2", False),
    ],
)
def test_compression_follows_accept_encoding(accept_encoding: str, *, compressed: bool) -> None:
    """Compress a response only when the request accepts gzip with positive quality."""
    # Arrange
    client = frontend_client()

    # Act
    response = client.get("/page", headers={"accept-encoding": accept_encoding})

    # Assert
    assert (response.headers.get("content-encoding") == "gzip") is compressed
    assert response.text == BODY


def test_compressible_response_shares_one_weak_validator() -> None:
    """Let caches tell identity and gzip representations apart without separate validators."""
    # Arrange
    client = frontend_client()

    # Act
    identity = client.get("/page", headers={"accept-encoding": "identity"})
    gzip = client.get("/page", headers={"accept-encoding": "gzip"})

    # Assert
    assert identity.headers["etag"] == gzip.headers["etag"] == f"W/{ETAG}"
    assert identity.headers["vary"] == gzip.headers["vary"] == "Accept-Encoding"


@pytest.mark.parametrize(("path", "headers"), [("/page", {"range": "bytes=0-99"}), ("/image.png", {})])
def test_byte_exact_response_keeps_identity_representation(path: str, headers: dict[str, str]) -> None:
    """Serve range requests and compressed formats unchanged with their strong validator."""
    # Arrange
    client = frontend_client()

    # Act
    response = client.get(path, headers={"accept-encoding": "gzip", **headers})

    # Assert
    assert "content-encoding" not in response.headers
    assert "vary" not in response.headers
    assert response.headers["etag"] == ETAG


@pytest.mark.parametrize(
    ("path", "cache_control"),
    [
        ("/page", "no-cache"),
        ("/favicon.ico", "public, max-age=86400"),
        ("/favicon.svg", "public, max-age=86400"),
        ("/explicit", "private, max-age=60"),
        ("/missing", None),
        ("/data.json", None),
    ],
)
def test_cache_policy_defaults(path: str, cache_control: str | None) -> None:
    """Apply frontend cache defaults without overriding routes or caching failures."""
    # Arrange
    client = frontend_client()

    # Act
    response = client.get(path)

    # Assert
    assert response.headers.get("cache-control") == cache_control
