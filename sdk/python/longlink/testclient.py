from httpx2 import Cookies
from typing import Unpack, Literal, TypedDict
from longlink.app import LongLink, RuntimeState
from http.cookiejar import CookieJar
from longlink.storage import create_storage
from fastapi.testclient import TestClient as FastAPITestClient
from longlink.database.base import Database
from longlink.utils.settings import Envs


class ClientOptions(TypedDict, total=False):
    """Describe options forwarded unchanged to FastAPI's test client."""

    base_url: str
    raise_server_exceptions: bool
    root_path: str
    backend: Literal["asyncio", "trio"]
    backend_options: dict[str, object] | None
    cookies: Cookies | CookieJar | dict[str, str] | list[tuple[str, str]] | None
    headers: dict[str, str] | None
    follow_redirects: bool
    client: tuple[str, int]


class TestClient(FastAPITestClient):
    """Use the testing environment for an existing LongLink application."""

    def __init__(self, app: LongLink, **kwargs: Unpack[ClientOptions]) -> None:
        """Install in-memory services before the client handles requests."""
        # Configure only this app; importing the client must not change process state.
        settings = Envs(ENV="testing", STORAGE_BUCKET=None, STORAGE_PREFIX=None)
        storage = create_storage(settings)
        database = Database(settings)
        app.state.longlink = RuntimeState(storage=storage, database=database)

        # Initialize the client after the application owns its isolated services.
        super().__init__(app, **kwargs)
