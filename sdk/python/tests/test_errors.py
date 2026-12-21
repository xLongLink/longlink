import pytest
import logging
import secrets
from http import HTTPStatus
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
from longlink.errors import install_error_handlers
from longlink.storage import MissingFileError
from fastapi.responses import JSONResponse
from fastapi.testclient import TestClient


def test_installed_http_handler_preserves_bodyless_status_and_headers() -> None:
    """Return a bodyless HTTP response without discarding its headers."""
    # Arrange
    app = FastAPI()

    @app.delete("/resource", response_model=None)
    async def delete_resource() -> None:
        """Return a response with a body-prohibited status.

        Raises
        ------
        HTTPException
            A 204 result with an operation identifier for error-handler processing.

        """
        raise HTTPException(status_code=204, headers={"x-operation-id": "operation-123"})

    install_error_handlers(app)
    client = TestClient(app)

    # Act
    with client:
        response = client.delete("/resource")

    # Assert
    assert response.status_code == HTTPStatus.NO_CONTENT
    assert response.content == b""
    assert response.headers["x-operation-id"] == "operation-123"


def test_installed_http_handler_falls_back_for_blank_detail_and_preserves_headers() -> None:
    """Replace a blank HTTP error detail without discarding its status or headers."""
    # Arrange
    app = FastAPI()

    @app.get("/resource", response_model=None)
    async def get_resource() -> None:
        """Return an HTTP error without a useful detail.

        Raises
        ------
        HTTPException
            A forbidden response carrying blank detail and an operation identifier.

        """
        raise HTTPException(status_code=403, detail="   ", headers={"x-operation-id": "operation-123"})

    install_error_handlers(app)
    client = TestClient(app)

    # Act
    with client:
        response = client.get("/resource")

    # Assert
    assert response.status_code == HTTPStatus.FORBIDDEN
    assert response.json() == {"detail": "The request could not be completed."}
    assert response.headers["x-operation-id"] == "operation-123"


def test_installed_validation_handler_hides_submitted_values() -> None:
    """Return the stable public validation message without echoed input."""
    # Arrange
    app = FastAPI()

    class Payload(BaseModel):
        """Require a numeric value from the request body."""

        quantity: int

    @app.post("/orders")
    async def create_order(payload: Payload) -> Payload:
        """Return validated request data.

        Returns
        -------
        Payload
            Request payload accepted by the route's validation schema.

        """
        return payload

    install_error_handlers(app)
    client = TestClient(app)

    # Act
    with client:
        response = client.post("/orders", json={"quantity": "secret-value"})

    # Assert
    assert response.status_code == HTTPStatus.UNPROCESSABLE_ENTITY
    assert response.json() == {"detail": "Invalid request. Please check your input and try again."}


def test_installed_handlers_preserve_a_solution_owned_http_handler() -> None:
    """Leave a Solution's explicit HTTP error response contract unchanged."""
    # Arrange
    app = FastAPI()

    @app.exception_handler(HTTPException)
    def solution_http_handler(_request: object, error: HTTPException) -> JSONResponse:
        """Return the Solution-owned error envelope.

        Returns
        -------
        JSONResponse
            Solution-specific error body preserving the exception status.

        """
        return JSONResponse(status_code=error.status_code, content={"solution": error.detail})

    @app.get("/orders", response_model=None)
    async def get_orders() -> None:
        """Return a Solution-owned HTTP error.

        Raises
        ------
        HTTPException
            A custom 418 error handled by the Solution's registered handler.

        """
        raise HTTPException(status_code=418, detail="Custom response")

    install_error_handlers(app)
    client = TestClient(app)

    # Act
    with client:
        response = client.get("/orders")

    # Assert
    assert response.status_code == HTTPStatus.IM_A_TEAPOT
    assert response.json() == {"solution": "Custom response"}


@pytest.mark.parametrize("error_type", [RuntimeError, FileNotFoundError])
def test_installed_unexpected_error_handler_keeps_exception_values_out_of_logs_and_response(
    caplog: pytest.LogCaptureFixture,
    error_type: type[Exception],
) -> None:
    """Retain diagnostic stack locations without logging or returning sensitive exception values."""
    # Arrange
    app = FastAPI()
    secret = secrets.token_urlsafe(32)

    @app.get("/orders", response_model=None)
    async def fail_request() -> None:
        """Raise an exception carrying a sensitive value at the real HTTP boundary."""
        raise error_type(secret)

    install_error_handlers(app)
    client = TestClient(app, raise_server_exceptions=False)

    # Act
    with client, caplog.at_level(logging.ERROR, logger="longlink.errors"):
        response = client.get("/orders")

    # Assert
    assert response.status_code == HTTPStatus.INTERNAL_SERVER_ERROR
    assert response.json() == {"detail": "An unexpected error occurred. Please try again later."}
    assert response.headers["cache-control"] == "no-store"
    assert f"Unhandled error {error_type.__name__}" in caplog.text
    assert __file__ in caplog.text
    assert "in fail_request" in caplog.text
    assert secret not in caplog.text


def test_installed_handlers_preserve_a_solution_owned_storage_handler() -> None:
    """Allow Solutions to customize the dedicated storage-not-found response."""
    # Arrange
    app = FastAPI()

    @app.exception_handler(MissingFileError)
    def missing_report(_request: object, _error: MissingFileError) -> JSONResponse:
        """Return the Solution's own missing-file contract.

        Returns
        -------
        JSONResponse
            Solution-specific 410 response for an expired report.

        """
        return JSONResponse(status_code=410, content={"detail": "Report expired"})

    @app.get("/report", response_model=None)
    async def report() -> None:
        """Raise the same dedicated error used by missing stored files.

        Raises
        ------
        MissingFileError
            The report is absent from its backend storage location.

        """
        msg = "private/reports/report.pdf"
        raise MissingFileError(msg)

    install_error_handlers(app)

    # Act
    with TestClient(app) as client:
        response = client.get("/report")

    # Assert
    assert response.status_code == HTTPStatus.GONE
    assert response.json() == {"detail": "Report expired"}
