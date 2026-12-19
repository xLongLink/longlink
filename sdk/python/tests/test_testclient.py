import anyio
import pytest
from http import HTTPStatus
from typing import TYPE_CHECKING
from fastapi import Request
from pathlib import Path
from longlink import Context
from sqlalchemy import event
from longlink.app import LongLink
from longlink.testclient import TestClient as SolutionTestClient
from starlette.responses import RedirectResponse
from longlink.storage.filesystem import Filesystem
from fsspec.implementations.local import LocalFileSystem

if TYPE_CHECKING:
    from sqlalchemy.engine import Engine


@pytest.mark.usefixtures("solution_source")
def test_solution_test_client_replaces_development_services_with_testing_services(monkeypatch: pytest.MonkeyPatch) -> None:
    """Select in-memory services and the testing user for an existing development app."""
    # Arrange
    monkeypatch.setenv("LONGLINK_ENV", "development")
    app = LongLink()
    assert isinstance(app.state.longlink.storage, Filesystem)
    assert isinstance(app.state.longlink.storage.filesystem.fs, LocalFileSystem)
    assert Path(app.state.longlink.storage.filesystem.path) == Path.cwd() / ".storage"
    disposed: list[Engine] = []

    @app.get("/api/me")
    def testing_user(value: Context) -> str:
        """Return the user selected by the testing client.

        Returns
        -------
        str
            Name of the user installed by the SDK testing client.

        """
        # Observe disposal of the replacement services rather than the original development database.
        event.listen(value.database.get_bind(), "engine_disposed", disposed.append)
        assert value.user is not None
        return value.user.name

    # Act
    client = SolutionTestClient(app)
    with client:
        objects = app.state.longlink.storage
        assert isinstance(objects, Filesystem)
        user_response = client.get("/api/me")
        assert client.portal is not None
        client.portal.call(objects.write, "report.txt", b"report")
        assert client.portal.call(objects.exists, "report.txt")

    # Assert
    assert user_response.status_code == HTTPStatus.OK
    assert user_response.json() == "Testing user"
    assert len(disposed) == 1
    assert not anyio.run(objects.exists, "report.txt")
    assert not Path("dev.db").exists()

    # Testing writes must not create files on the development filesystem.
    assert not Path("report.txt").exists()
    assert not Path(".storage/report.txt").exists()


@pytest.mark.usefixtures("solution_source")
def test_solution_test_client_preserves_request_and_error_options() -> None:
    """Forward client configuration while installing isolated testing services."""
    # Arrange
    app = LongLink()

    @app.get("/request")
    def request_details(request: Request) -> dict[str, object]:
        """Expose request configuration received through the SDK client.

        Returns
        -------
        dict[str, object]
            Host, header, cookie, client address, and root path observed by the application.

        """
        return {
            "host": request.url.hostname,
            "header": request.headers.get("x-client"),
            "cookie": request.cookies.get("session"),
            "client": request.client.host if request.client is not None else None,
            "root_path": request.scope["root_path"],
        }

    @app.get("/redirect")
    def redirect() -> RedirectResponse:
        """Redirect to the request configuration endpoint.

        Returns
        -------
        RedirectResponse
            Redirect used to exercise the client's follow-redirects policy.

        """
        return RedirectResponse("/request")

    @app.get("/fail")
    def fail() -> None:
        """Raise an application exception for the client's error policy.

        Raises
        ------
        RuntimeError
            Deliberate application failure used to exercise the client's exception policy.

        """
        msg = "endpoint failed"
        raise RuntimeError(msg)

    client = SolutionTestClient(
        app,
        base_url="https://solution.example",
        raise_server_exceptions=False,
        root_path="/solution",
        backend="asyncio",
        backend_options={"use_uvloop": False},
        cookies={"session": "client-session"},
        headers={"x-client": "configured"},
        follow_redirects=False,
        client=("192.0.2.10", 12345),
    )

    # Act
    with client:
        response = client.get("/request")
        redirected = client.get("/redirect")
        failed = client.get("/fail")

    # Assert
    assert response.status_code == HTTPStatus.OK
    assert response.json() == {
        "host": "solution.example",
        "header": "configured",
        "cookie": "client-session",
        "client": "192.0.2.10",
        "root_path": "/solution",
    }
    assert redirected.status_code == HTTPStatus.TEMPORARY_REDIRECT
    assert redirected.headers["location"] == "/request"
    assert failed.status_code == HTTPStatus.INTERNAL_SERVER_ERROR
