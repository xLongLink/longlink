import re
import httpx2
import logging
from typing import Any, Unpack, Literal
from fastapi import FastAPI, APIRouter
from fastmcp import FastMCP
from pathlib import Path
from longlink import views, identity, permissions
from contextlib import ExitStack, AsyncExitStack, asynccontextmanager
from dataclasses import dataclass
from collections.abc import Mapping, Callable, AsyncGenerator
from fastapi.routing import APIRoute, RouteContext, iter_route_contexts
from longlink.errors import install_error_handlers
from longlink.logger import api_access_filter
from starlette.types import Send, Scope, ASGIApp, Receive
from longlink.routing import ApiRouteOptions, RouteDecorators, IncludeRouterOptions
from longlink.storage import Storage, create_storage
from fastapi.responses import Response, RedirectResponse
from starlette.routing import Match, Mount, Route
from longlink.constants import ROOT
from longlink.middleware import FrontendMiddleware
from fastapi.openapi.utils import get_openapi
from starlette.staticfiles import StaticFiles
from longlink.database.base import Database
from longlink.routes.runtime import router
from longlink.utils.settings import Envs
from fastmcp.utilities.openapi import HTTPRoute
from starlette.middleware.cors import CORSMiddleware
from fastmcp.server.dependencies import get_http_headers
from longlink.middleware.identity import IdentityMiddleware
from fastmcp.server.providers.openapi import OpenAPITool, OpenAPIResource, OpenAPIResourceTemplate


class _MCPEndpoint:
    """Dispatch the fixed MCP route to the current application lifespan."""

    app: ASGIApp = Response(status_code=404)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        """Forward requests only while the MCP server is active."""
        await self.app(scope, receive, send)


class _MCPTransport(httpx2.ASGITransport):
    """Forward only the current MCP caller's credentials to the Solution."""

    async def handle_async_request(self, request: httpx2.Request) -> httpx2.Response:
        """Send the request with credentials from the current MCP context.

        Returns
        -------
        httpx2.Response
            The in-process Solution response.

        """
        headers = get_http_headers(include={"authorization", "cookie"})
        for name in ("authorization", "cookie", "x-longlink-identity"):
            request.headers.pop(name, None)
            if name in headers:
                request.headers[name] = headers[name]
        return await super().handle_async_request(request)


@dataclass(slots=True)
class RuntimeState:
    """Hold mutable SDK state for one FastAPI application."""

    storage: Storage
    database: Database


def _view_handler(content: bytes) -> Callable[[], Response]:
    """Capture JSX source without exposing it as a request parameter.

    Returns
    -------
    Callable[[], Response]
        Endpoint serving the captured JSX bytes as plain text.

    """

    # Bind each document in its own closure before FastAPI inspects the endpoint signature.
    def view() -> Response:
        """Return JSX source captured during application startup without executing it.

        Returns
        -------
        Response
            Plain-text response containing the captured JSX source.

        """
        return Response(content, media_type="text/plain")

    return view


class LongLink(RouteDecorators, FastAPI):
    """LongLink runtime application with Platform services installed."""

    def __init__(self) -> None:
        """Install runtime services, routes, and the frontend fallback.

        Raises
        ------
        FileNotFoundError
            A required packaged frontend asset is missing.
        ValueError
            The Solution source directory is missing.

        """
        super().__init__()

        # Validate the Platform-provided runtime environment before loading Solution files.
        settings = Envs()

        # Require the frontend and component runtime packaged with this SDK before loading Solution files.
        frontend_directory = ROOT / ".static" / "web"
        for asset in ("index.html", "views/runtime.js", "views/runtime.css", "views/runtime.json"):
            asset_path = frontend_directory / asset
            if not asset_path.is_file():
                msg = f"Required frontend asset is missing: {asset_path}"
                raise FileNotFoundError(msg)

        # Validate the manifest's content version separately from file existence.
        manifest_path = frontend_directory / "views" / "runtime.json"
        view_runtime = views.ViewRuntime.model_validate_json(manifest_path.read_bytes())

        # Solutions provide .jsx files in the generated source layout.
        views_directory = Path.cwd() / "src" / "views"
        if not views_directory.is_dir():
            msg = f"Solution source directory is required: {views_directory}"
            raise ValueError(msg)

        # Validate the complete catalog before installing runtime services.
        discovered_views = views.discover(views_directory)
        view_definitions = [definition for definition, _ in discovered_views]

        # Declare the pinned runtime once for the complete Solution catalog.
        view_manifest = views.ViewManifest(views=view_definitions, runtime=view_runtime)

        # Initialize Solution storage and database connections.
        storage = create_storage(settings)
        database = Database(settings)
        runtime = RuntimeState(storage=storage, database=database)

        # Supply safe defaults while preserving Solution-owned exception handlers.
        install_error_handlers(self)

        # Compress the embedded frontend and apply safe browser cache policies.
        self.add_middleware(FrontendMiddleware)

        # Development and production share the same API access filtering.
        if settings.ENV != "testing":
            access_logger = logging.getLogger("uvicorn.access")

            # Avoid installing the access filter more than once.
            if api_access_filter not in access_logger.filters:
                access_logger.addFilter(api_access_filter)

        # Own framework documentation and SDK endpoints in one private router branch.
        self._mcp_endpoint = _MCPEndpoint()
        self._runtime_router = APIRouter(routes=[Route("/mcp", endpoint=self._mcp_endpoint), *self.router.routes])
        self.router.routes.clear()
        self._runtime_router.include_router(router(view_manifest))
        self.include_router(self._runtime_router)
        self._runtime_branch = self.router.routes[-1]

        # Only production requests with a valid Platform identity may reach Solution routes.
        self.add_middleware(IdentityMiddleware, identity_secret=settings.IDENTITY_SECRET, mode=settings.ENV)
        if settings.ENV == "development":
            self.add_middleware(
                CORSMiddleware,
                allow_origins=["http://localhost:5173"],
                allow_credentials=True,
                allow_methods=["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"],
                allow_headers=["Content-Type"],
            )

        self.state.longlink = runtime

        # Views are registered once before the frontend mount is installed.
        for definition, content in discovered_views:
            self._runtime_router.add_api_route(f"/{definition.path}", _view_handler(content), methods=["GET"], include_in_schema=False)

        # Reserve the root redirect only when automatic navigation has a target.
        if view_manifest.resolved_tabs():
            self._runtime_router.add_api_route("/", self._redirect_root, methods=["GET"], include_in_schema=False)

        # Share the manifest catalog after registering Views so they cannot collide with themselves.
        self._view_manifest = view_manifest

        self._install_lifespan(settings, view_manifest)

        # Serve the embedded frontend as low-priority routes so Solution routes take precedence.
        self.frontend("/", directory=frontend_directory)

    def _install_lifespan(self, settings: Envs, view_manifest: views.ViewManifest) -> None:
        """Own MCP startup and cleanup around the application's existing lifespan."""
        # Preserve SDK startup and shutdown while giving MCP its own managed lifespan.
        runtime_lifespan = self.router.lifespan_context

        async def dispose_database() -> None:
            """Dispose the active database after application shutdown."""
            await self.state.longlink.database.dispose()

        async def close_storage() -> None:
            """Close the active storage after application shutdown."""
            await self.state.longlink.storage.close()

        @asynccontextmanager
        async def lifespan(app: FastAPI) -> AsyncGenerator[Mapping[str, Any]]:
            """Build the completed Solution catalog and close MCP sessions before runtime services.

            Yields
            ------
            Mapping[str, Any]
                Application lifespan state while runtime services and MCP sessions are open.

            """
            async with AsyncExitStack() as stack:
                # Dispose the active database last, even when startup replaces its runtime state.
                stack.push_async_callback(dispose_database)
                stack.push_async_callback(close_storage)
                guards = ExitStack()
                stack.enter_context(guards)
                state = await stack.enter_async_context(runtime_lifespan(app))

                # Discover registered business routes once and restore guards after application shutdown.
                business_routes = self.permission_routes()
                catalog = permissions.discover(business_routes)
                self.state.permission_catalog = catalog

                # Publish local personas only after all business roles are known.
                if settings.ENV == "development":
                    view_manifest.development_users = identity.development_users(catalog)

                # Keep guards installed through runtime lifespan shutdown.
                guards.enter_context(permissions.guarded(business_routes, catalog, self.routes))

                # Use a fresh schema, including routes registered after an earlier OpenAPI request.
                schema = get_openapi(
                    title=self.title,
                    version=self.version,
                    openapi_version=self.openapi_version,
                    description=self.description,
                    routes=business_routes,
                )

                # Keep MCP calls inside this application with request-scoped credentials.
                transport = _MCPTransport(app=self, raise_app_exceptions=False)
                client = httpx2.AsyncClient(
                    transport=transport,
                    base_url="http://solution",
                    timeout=10.0,
                )
                await stack.enter_async_context(client)

                def operation_metadata(route: HTTPRoute, component: OpenAPITool | OpenAPIResource | OpenAPIResourceTemplate) -> None:
                    """Bind remote tools to the endpoint catalog used by platform authorization."""
                    component.meta = {**(component.meta or {}), "longlink": {"method": route.method, "path": route.path}}

                mcp = FastMCP.from_openapi(openapi_spec=schema, client=client, name=self.title, mcp_component_fn=operation_metadata)

                mcp_app = mcp.http_app(path="/mcp", json_response=True)
                await stack.enter_async_context(mcp_app.lifespan(mcp_app))
                stack.callback(setattr, self._mcp_endpoint, "app", self._mcp_endpoint.app)
                self._mcp_endpoint.app = mcp_app
                yield state or {}

        self.router.lifespan_context = lifespan

    def permission_routes(self) -> list[RouteContext]:
        """Select the same registered business routes during build inspection and startup.

        Returns
        -------
        list[RouteContext]
            Business routes excluding SDK endpoints and static file mounts.

        Raises
        ------
        ValueError
            A Solution route is neither a FastAPI API route nor a supported static mount.

        """
        # Keep permission discovery independent of OpenAPI and application lifespan execution.
        # Static assets use application-wide identity admission, not business endpoint grants.
        routes = [
            route
            for route in iter_route_contexts([branch for branch in self.routes if branch is not self._runtime_branch])
            if not (isinstance(route.original_route, Mount) and isinstance(route.original_route.app, StaticFiles))
        ]
        if any(not isinstance(route.original_route, APIRoute) for route in routes):
            msg = "Solution permissions require FastAPI API routes; only StaticFiles mounts are supported"
            raise ValueError(msg)
        return routes

    def include_view(
        self,
        path: str,
        *,
        label: str | None = None,
        icon: str | None = None,
        width: Literal["wide", "compact"] = "compact",
    ) -> None:
        """Include a View as a tab with optional labeling and full-width or compact content.

        Raises
        ------
        ValueError
            The View path, tab options, or target is invalid, unknown, or already included.

        """
        # Accept only canonical JSX paths relative to the Solution's Views directory.
        if not isinstance(path, str) or not path.endswith(".jsx"):
            msg = "View path must be a relative .jsx file name"
            raise ValueError(msg)

        definition = next((view for view in self._view_manifest.views if f"{view.path.removeprefix('views/')}.jsx" == path), None)
        if definition is None:
            msg = f"Unknown View: {path}"
            raise ValueError(msg)

        # Navigation targets must resolve without route parameters or a root redirect loop.
        if definition.route == "/" or ":" in definition.route:
            msg = "Tabs must target a non-root static View"
            raise ValueError(msg)

        if label is not None and (not isinstance(label, str) or not label.strip()):
            msg = "Tab label must contain non-whitespace text"
            raise ValueError(msg)

        if icon is not None and (not isinstance(icon, str) or re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", icon) is None):
            msg = "Tab icon must be a Lucide kebab-case name"
            raise ValueError(msg)

        if not isinstance(width, str) or width not in {"wide", "compact"}:
            msg = "View width must be 'wide' or 'compact'"
            raise ValueError(msg)

        # Validate before switching from automatic tabs to explicit navigation.
        tabs = self._view_manifest.tabs
        if tabs is not None and any(tab.route == definition.route for tab in tabs):
            msg = f"View is already included: {path}"
            raise ValueError(msg)

        needs_root_redirect = not self._view_manifest.resolved_tabs()
        definition.width = width
        if tabs is None:
            tabs = []
            self._view_manifest.tabs = tabs

        tab = views.ViewTab(route=definition.route, label=label.strip() if label is not None else None, icon=icon)
        tabs.append(tab)

        # Explicit nested tabs need a redirect even when there were no automatic root tabs.
        if needs_root_redirect:
            self._runtime_router.add_api_route("/", self._redirect_root, methods=["GET"], include_in_schema=False)

    async def _redirect_root(self) -> RedirectResponse:
        """Resolve the first tab after Solution navigation registration is complete.

        Returns
        -------
        RedirectResponse
            Redirect to the first resolved navigation tab.

        """
        # A root redirect is registered only when automatic or explicit tabs exist.
        return RedirectResponse(self._view_manifest.resolved_tabs()[0].route)

    def include_router(self, router: APIRouter, **kwargs: Unpack[IncludeRouterOptions]) -> None:
        """Include Solution routes after validating them against View endpoints."""
        # Snapshot routes so a colliding include leaves no partial registration.
        added = len(self.router.routes)
        super().include_router(router, **kwargs)

        # Validate only after framework registration succeeds.
        self._validate_added_routes(added)

    def add_api_route(
        self,
        path: str,
        endpoint: Callable[..., object],
        **kwargs: Unpack[ApiRouteOptions],
    ) -> None:
        """Register a Solution route after validating it against View endpoints."""
        # Snapshot routes so a colliding registration leaves no partial registration.
        added = len(self.router.routes)
        super().add_api_route(path, endpoint, **kwargs)

        # Validate only after framework registration succeeds.
        self._validate_added_routes(added)

    def _validate_added_routes(self, added: int) -> None:
        """Roll back appended routes when View overlap validation fails.

        Raises
        ------
        ValueError
            An appended route shadows a registered View endpoint.

        """
        # Internal routes are installed before publishing the manifest for collision checks.
        manifest = getattr(self, "_view_manifest", None)
        if manifest is None:
            return

        # Solution routes added after startup respect the same View endpoint contract.
        routes = self.router.routes[added:]
        for definition in manifest.views:
            view_path = f"/{definition.path}"
            scope = {"type": "http", "method": "GET", "path": view_path}

            # Reject full route matches before they shadow a registered View.
            if any(route.matches(scope)[0] is Match.FULL for route in routes):
                del self.router.routes[added:]
                msg = f"View endpoint '{view_path}' overlaps a Solution route"
                raise ValueError(msg)
