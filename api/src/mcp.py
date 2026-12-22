from starlette.types import Send, Scope, ASGIApp, Message, Receive
from src.environments import env
from starlette.datastructures import Headers, MutableHeaders
from starlette.middleware.cors import CORSMiddleware


class MCPMiddleware:
    """Separate public MCP access from credentialed browser requests."""

    def __init__(self, app: ASGIApp) -> None:
        """Allow credentialed requests only from the local development frontend."""
        self.app = app
        self.development = None
        if env.api_url != env.PUBLIC_URL:
            self.development = CORSMiddleware(
                self._serve,
                allow_origins=[env.PUBLIC_URL],
                allow_credentials=True,
                allow_methods=["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"],
                allow_headers=["Content-Type"],
            )
        self.cors = CORSMiddleware(
            self._serve,
            allow_origins=["*"],
            allow_methods=["GET", "POST", "DELETE"],
            allow_headers=[
                "Authorization",
                "Content-Type",
                "Accept",
                "MCP-Session-Id",
                "MCP-Protocol-Version",
                "MCP-Method",
                "MCP-Name",
                "Last-Event-Id",
            ],
            # Browser clients need discovery and session headers from the proxy.
            expose_headers=["WWW-Authenticate", "MCP-Session-Id", "MCP-Protocol-Version"],
        )

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        """Leave consent, login, and other cookie-authenticated routes outside cross-origin access."""
        # Browser consent remains outside wildcard CORS.
        path = scope.get("path", "")
        public = path in {
            "/.well-known/oauth-authorization-server",
            "/api/v1/mcp/register",
            "/api/v1/mcp/token",
            "/api/v1/mcp/revoke",
            "/api/v1/mcp",
            "/.well-known/oauth-protected-resource",
            "/.well-known/oauth-protected-resource/api/v1/mcp",
        }
        if self.development and scope["type"] == "http" and Headers(scope=scope).get("origin") == env.PUBLIC_URL:
            await self.development(scope, receive, send)
        elif scope["type"] == "http" and public:
            await self.cors(scope, receive, send)
        else:
            await self._serve(scope, receive, send)

    async def _serve(self, scope: Scope, receive: Receive, send: Send) -> None:
        """Apply approval headers to real responses, without wrapping response bodies or streams."""
        # Leave unrelated routes and CORS-generated preflights on their existing response paths.
        if scope["type"] != "http" or not scope.get("path", "").startswith(("/api/v1/mcp/", "/mcp/authorize")):
            await self.app(scope, receive, send)
            return

        async def send_headers(message: Message) -> None:
            """Protect first-party approval from framing, caching, and referrer leakage."""
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                headers["Cache-Control"] = "no-store"
                headers["Referrer-Policy"] = "no-referrer"
                headers["X-Frame-Options"] = "DENY"
                headers["Content-Security-Policy"] = "frame-ancestors 'none'"
            await send(message)

        # Apply response policy without buffering the upstream body.
        await self.app(scope, receive, send_headers)
