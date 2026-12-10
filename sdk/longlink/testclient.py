from httpx2 import Cookies
from typing import Literal
from longlink.app import LongLink, RuntimeState
from http.cookiejar import CookieJar
from longlink.storage import create_storage
from fastapi.testclient import TestClient as FastAPITestClient
from longlink.database.base import Database
from longlink.utils.settings import Envs


class TestClient(FastAPITestClient):
    """Use the testing environment for an existing LongLink application."""

    def __init__(
        self,
        app: LongLink,
        *,
        base_url: str = "http://testserver",
        raise_server_exceptions: bool = True,
        root_path: str = "",
        backend: Literal["asyncio", "trio"] = "asyncio",
        backend_options: dict[str, object] | None = None,
        cookies: Cookies | CookieJar | dict[str, str] | list[tuple[str, str]] | None = None,
        headers: dict[str, str] | None = None,
        follow_redirects: bool = True,
        client: tuple[str, int] = ("testclient", 50000),
    ) -> None:
        """Install in-memory services before the client handles requests."""
        # Configure only this app; importing the client must not change process state.
        settings = Envs(ENV="testing", STORAGE_BUCKET=None, STORAGE_PREFIX=None)
        storage = create_storage(settings)
        database = Database(settings)
        app.state.longlink = RuntimeState(storage=storage, database=database)

        # Initialize the client after the application owns its isolated services.
        super().__init__(
            app,
            base_url=base_url,
            raise_server_exceptions=raise_server_exceptions,
            root_path=root_path,
            backend=backend,
            backend_options=backend_options,
            cookies=cookies,
            headers=headers,
            follow_redirects=follow_redirects,
            client=client,
        )
