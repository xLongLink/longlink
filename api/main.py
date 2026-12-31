import asyncio
import logging
import contextlib
from src import auth, errors, gateway
from http import HTTPStatus
from uuid import UUID
from fastapi import FastAPI, Request, Response
from pathlib import Path
from src.mcp import MCPMiddleware
from pydantic import TypeAdapter
from src.utils import jobs
from src.logger import api_access_filter
from src.routes import mcp
from src.frontend import DevelopmentCORS, FrontendMiddleware
from src.routes.v1 import runtime
from src.kubernetes import client
from src.operations import invoices, hibernation
from collections.abc import Callable, Awaitable, AsyncGenerator
from src.environments import env
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse
from src.utils.cookies import AUTHENTICATION_COOKIES
from starlette.routing import Route
from src.database.session import dispose_engine
from src.database.services import public

# Keep successful Kubernetes probes out of the Platform API access log.
logging.getLogger("uvicorn.access").addFilter(api_access_filter)


@contextlib.asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncGenerator[None, None]:
    """Run this API replica's background jobs."""
    # Dispose shared resources in reverse registration order, even when cleanup fails.
    async with contextlib.AsyncExitStack() as stack:
        stack.push_async_callback(dispose_engine)
        stack.push_async_callback(client.dispose_clients)
        await stack.enter_async_context(gateway.app.lifespan(gateway.app))
        tasks: tuple[asyncio.Task[None], ...] = ()

        try:
            # Start database work independently so static routes remain available during database outages.
            tasks = (
                asyncio.create_task(jobs.run_administrator_reconciler()),
                asyncio.create_task(jobs.run_operation_scheduler()),
                asyncio.create_task(invoices.run()),
                asyncio.create_task(hibernation.run()),
            )

            yield
        finally:
            # Always stop background consumers before releasing their shared transports and database pool.
            for task in tasks:
                task.cancel()

            # Join every worker before propagating failure so another worker's cleanup can still finish.
            results = await asyncio.gather(*tasks, return_exceptions=True)
            for result in results:
                # Worker cancellation is expected; other cleanup failures must propagate.
                if isinstance(result, BaseException) and not isinstance(result, asyncio.CancelledError):
                    raise result


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None, title="LongLink Platform API", version="1.0.0")


UNSAFE_METHODS = frozenset({"POST", "PUT", "PATCH", "DELETE"})


# Apply the same public contract to HTTP, validation, and unexpected failures.
errors.install_error_handlers(app)


@app.middleware("http")
async def apply_response_policies(request: Request, call_next: Callable[[Request], Awaitable[Response]]) -> Response:
    """Enforce browser write origins and protect authenticated or missing-page responses.

    Returns:
        The policy-adjusted response, or a 403 response for an untrusted write origin.

    """
    # Cookie-authenticated browser writes must originate from a trusted frontend origin.
    if (
        request.method in UNSAFE_METHODS
        and AUTHENTICATION_COOKIES.intersection(request.cookies)
        and request.headers.get("origin") != env.PUBLIC_URL
    ):
        return JSONResponse(status_code=403, content={"detail": "Origin required"})

    # Apply response policies only after admitting the request and completing downstream handling.
    response = await call_next(request)

    # Authentication dependencies set this only after validating the browser credential.
    if getattr(request.state, "user", None) is not None:
        response.headers.setdefault("Cache-Control", "no-store")

    # Publish crawler instructions before JavaScript runs on missing frontend pages.
    if response.status_code == HTTPStatus.NOT_FOUND and response.headers.get("content-type", "").startswith("text/html"):
        response.headers["X-Robots-Tag"] = "noindex"

    return response


app.add_middleware(FrontendMiddleware)
app.add_middleware(MCPMiddleware)
if env.api_url != env.PUBLIC_URL:
    app.add_middleware(DevelopmentCORS)


@app.middleware("http")
async def redirect_public_hostname(request: Request, call_next: Callable[[Request], Awaitable[Response]]) -> Response:
    """Redirect the production apex hostname without affecting other installations.

    Returns:
        A permanent hostname redirect, or the downstream response for other hosts.

    """
    # Normalize the public hostname before frontend routing or authentication runs.
    if request.url.hostname == "longlink.dev":
        raw_path = request.scope.get("raw_path")
        path = raw_path.decode("latin-1") if raw_path is not None else request.url.path
        url = request.url.replace(scheme="https", netloc="www.longlink.dev", path=path)
        return RedirectResponse(str(url), status_code=308)

    return await call_next(request)


# Register the versioned Platform API after constructing the application.
app.include_router(runtime.router)
app.include_router(mcp.router)
app.router.routes.append(Route("/api/v1/mcp", endpoint=gateway.endpoint, methods=["GET", "POST", "DELETE"]))
static_dir = Path(__file__).resolve().parent / "src" / ".static" / "web"
if static_dir.exists():
    # Serve the prerendered home document before registering the generic SPA fallback.
    @app.api_route("/", methods=["GET", "HEAD"], include_in_schema=False)
    def frontend_root() -> FileResponse:
        """Return the prerendered LongLink home page.

        Returns:
            The prerendered home document.

        """
        return FileResponse(static_dir / "__root.html")

    def redirect_editor(request: Request) -> RedirectResponse:
        """Normalize the editor URL.

        Returns:
            A permanent redirect preserving the selected organization.

        """
        query = f"?{request.url.query}" if request.url.query else ""
        return RedirectResponse(f"/editor/{query}", status_code=308)

    @app.api_route("/index.html", methods=["GET", "HEAD"], include_in_schema=False)
    def redirect_frontend_index(request: Request) -> RedirectResponse:
        """Redirect the generic frontend fallback document to the prerendered home page.

        Returns:
            A permanent home-page redirect preserving the query string.

        """
        query = f"?{request.url.query}" if request.url.query else ""
        return RedirectResponse(f"/{query}", status_code=308)

    # Only declared application routes may use the generic SPA document.
    spa_paths_adapter = TypeAdapter(list[str])
    spa_paths = spa_paths_adapter.validate_json((static_dir / "spa.json").read_bytes())

    def frontend_spa() -> FileResponse:
        """Return the client-rendered application for a known route.

        Returns:
            The application shell.

        """
        return FileResponse(static_dir / "index.html")

    for spa_path in spa_paths:
        # Retired links must stay missing, and root UUID routes need publication checks.
        if spa_path.startswith(("/explore/solutions", "/{organization}/{solution}")):
            continue
        endpoint = redirect_editor if spa_path == "/editor" else frontend_spa
        app.add_api_route(spa_path, endpoint, methods=["GET", "HEAD"], include_in_schema=False)
        app.add_api_route(f"{spa_path}/", frontend_spa, methods=["GET", "HEAD"], include_in_schema=False)

    # Serve the dedicated error URL with the same status as unknown frontend paths.
    @app.api_route("/404.html", methods=["GET", "HEAD"], include_in_schema=False)
    @app.api_route("/404", methods=["GET", "HEAD"], include_in_schema=False)
    @app.api_route("/404/", methods=["GET", "HEAD"], include_in_schema=False)
    @app.api_route("/explore/solutions", methods=["GET", "HEAD"], include_in_schema=False)
    @app.api_route("/explore/solutions/{path:path}", methods=["GET", "HEAD"], include_in_schema=False)
    def frontend_not_found() -> FileResponse:
        """Return the prerendered missing-page document without indexing it.

        Returns:
            The prerendered error document with status 404.

        """
        return FileResponse(static_dir / "404.html", status_code=404)

    @app.api_route("/{organization:uuid}/{solution:uuid}", methods=["GET", "HEAD"], include_in_schema=False)
    @app.api_route("/{organization:uuid}/{solution:uuid}/{path:path}", methods=["GET", "HEAD"], include_in_schema=False)
    async def frontend_public_solution(organization: UUID, solution: UUID, session: auth.Session) -> FileResponse:
        """Serve published Solution views only under their owning Organization.

        Returns:
            An uncached application shell for a published Solution, otherwise a 404 document.

        """
        # UUID converters keep reserved namespaces and static assets out of this route.
        if not await public.is_published(session, organization, solution):
            return frontend_not_found()
        return FileResponse(static_dir / "index.html", headers={"Cache-Control": "no-store"})

    app.frontend("/", directory=static_dir, fallback="404.html")
