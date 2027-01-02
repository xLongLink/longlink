import re
from http import HTTPStatus
from starlette.types import Send, Scope, ASGIApp, Message, Receive
from starlette.datastructures import Headers, MutableHeaders
from starlette.middleware.cors import CORSMiddleware
from starlette.middleware.gzip import GZipResponder

HASHED_ASSET_PATH = re.compile(r"^/assets/.+-[A-Za-z0-9_-]{8,}\.[A-Za-z0-9]+$")
INCOMPRESSIBLE_SUFFIXES = (".avif", ".gif", ".gz", ".ico", ".jpeg", ".jpg", ".png", ".webp", ".woff2", ".zip")
CACHEABLE_RESPONSE_STATUSES = frozenset((200, 206, 304))


class DevelopmentCORS(CORSMiddleware):
    """Allow credentialed requests from the local Bun frontend."""

    def __init__(self, app: ASGIApp) -> None:
        """Restrict browser access to the development origin."""
        super().__init__(
            app,
            allow_origins=["http://localhost:5173"],
            allow_credentials=True,
            allow_methods=["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"],
            allow_headers=["Content-Type", "X-LongLink-Account"],
            expose_headers=["X-Solution-Id"],
        )

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        """Leave other origins to the application's own CORS policies."""
        if scope["type"] == "http" and self.is_allowed_origin(Headers(scope=scope).get("origin", "")):
            await super().__call__(scope, receive, send)
        else:
            await self.app(scope, receive, send)


def accepts_gzip(value: str) -> bool:
    """Return whether an Accept-Encoding value permits gzip.

    Returns
    -------
    bool
        Whether gzip has positive quality after explicit and wildcard preferences are resolved.

    """
    gzip_quality: float | None = None
    wildcard_quality = 0.0

    # Parse gzip and wildcard quality values rather than using a substring check.
    for item in value.split(","):
        encoding, *parameters = item.split(";")
        normalized_encoding = encoding.strip().lower()
        if normalized_encoding not in {"gzip", "*"}:
            continue

        # Accept-Encoding defaults each listed encoding to full quality.
        quality = 1.0
        for parameter in parameters:
            name, separator, raw_quality = parameter.partition("=")

            # Explicit quality values override the encoding's default preference.
            if separator and name.strip().lower() == "q":
                try:
                    quality = float(raw_quality.strip())

                # Invalid quality values disable the encoding instead of enabling compression.
                except ValueError:
                    quality = 0.0

        # Invalid quality ranges must not enable compression through the wildcard fallback.
        if not 0.0 <= quality <= 1.0:
            quality = 0.0
        if normalized_encoding == "gzip":
            gzip_quality = quality
        else:
            wildcard_quality = quality

    # An explicit gzip preference overrides the wildcard encoding preference.
    return (gzip_quality if gzip_quality is not None else wildcard_quality) > 0.0


def _apply_headers(headers: MutableHeaders, path: str, status: int, *, compression_candidate: bool) -> None:
    """Apply representation validators and cache defaults without changing the response body."""
    # Shared caches must distinguish identity and gzip-capable requests.
    if compression_candidate:
        vary_values = {item.strip().lower() for item in headers.get("vary", "").split(",")}
        if "accept-encoding" not in vary_values:
            headers.add_vary_header("Accept-Encoding")

    # Potentially compressed resources share one weak validator across representations.
    etag = headers.get("etag")
    if etag and compression_candidate and not etag.startswith("W/"):
        headers["etag"] = f"W/{etag}"

    # Preserve explicit route policies before applying frontend defaults.
    if "cache-control" not in headers:
        if headers.get("content-type", "").startswith("text/html") and status in CACHEABLE_RESPONSE_STATUSES:
            headers["cache-control"] = "no-cache"
        elif HASHED_ASSET_PATH.fullmatch(path) and status in CACHEABLE_RESPONSE_STATUSES:
            # Content-hashed assets remain immutable across deployments.
            headers["cache-control"] = "public, max-age=31536000, immutable"
        elif path.startswith("/assets/"):
            headers["cache-control"] = "no-store" if status >= HTTPStatus.BAD_REQUEST else "no-cache"

        # The unversioned favicons use bounded rather than immutable caching.
        elif path in {"/favicon.ico", "/favicon.svg"} and status in CACHEABLE_RESPONSE_STATUSES:
            headers["cache-control"] = "public, max-age=86400"


class FrontendMiddleware:
    """Apply safe compression and browser cache policies to LongLink responses."""

    def __init__(self, app: ASGIApp) -> None:
        """Prepare identity and gzip response paths for one application."""
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        """Compress eligible responses and adjust their cache headers."""
        # Pass non-HTTP scopes through without response policy changes.
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        # Derive response policy inputs from the request headers and path.
        request_headers = Headers(scope=scope)
        path = scope["path"]
        compression_candidate = "range" not in request_headers and not path.lower().endswith(INCOMPRESSIBLE_SUFFIXES)

        async def send_with_headers(message: Message) -> None:
            """Apply representation and cache headers before the response starts."""
            # Body messages do not carry response headers.
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                _apply_headers(headers, path, message["status"], compression_candidate=compression_candidate)

            await send(message)

        # Range responses retain identity byte offsets; other eligible responses may use gzip.
        if compression_candidate and accepts_gzip(request_headers.get("accept-encoding", "")):
            responder = GZipResponder(self.app, minimum_size=1000, compresslevel=6)
            await responder(scope, receive, send_with_headers)
            return

        await self.app(scope, receive, send_with_headers)
