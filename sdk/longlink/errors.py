import logging
import traceback
from http import HTTPStatus
from fastapi import FastAPI, Request, exception_handlers
from fastapi.utils import is_body_allowed_for_status_code
from fastapi.responses import Response, JSONResponse
from fastapi.exceptions import RequestValidationError
from starlette.exceptions import HTTPException
from longlink.storage.base import MissingFileError

logger = logging.getLogger(__name__)


async def http_error_response(_request: Request, error: HTTPException) -> Response:
    """Keep HTTP status and headers while returning a readable error detail.

    Returns
    -------
    Response
        Error response preserving status and headers, without a body when the status forbids one.

    """
    # Preserve responses whose status prohibits a body.
    if not is_body_allowed_for_status_code(error.status_code):
        return Response(status_code=error.status_code, headers=error.headers)

    detail = error.detail if isinstance(error.detail, str) and error.detail.strip() else "The request could not be completed."
    return JSONResponse(status_code=error.status_code, content={"detail": detail}, headers=error.headers)


async def validation_error_response(_request: Request, _error: RequestValidationError) -> JSONResponse:
    """Reject invalid input without exposing submitted values or validator diagnostics.

    Returns
    -------
    JSONResponse
        Generic 422 response without input values or internal validation details.

    """
    return JSONResponse(status_code=422, content={"detail": "Invalid request. Please check your input and try again."})


async def missing_file_response(_request: Request, _error: MissingFileError) -> JSONResponse:
    """Report an absent stored file without exposing its backend path.

    Returns
    -------
    JSONResponse
        Generic 404 response without the storage path.

    """
    return JSONResponse(status_code=404, content={"detail": "File not found"})


async def unexpected_error_response(_request: Request, error: Exception) -> JSONResponse:
    """Log unexpected failures server-side and return a safe public message.

    Returns
    -------
    JSONResponse
        Non-cacheable 500 response without internal exception details.

    """
    # Record the failure type and stack locations without exception values, SQL parameters, or submitted inputs.
    stack = "\n".join(
        f"  {frame.f_code.co_filename}:{lineno} in {frame.f_code.co_name}" for frame, lineno in traceback.walk_tb(error.__traceback__)
    )
    logger.error("Unhandled error %s\n%s", type(error).__name__, stack)
    return JSONResponse(
        status_code=500,
        content={"detail": "An unexpected error occurred. Please try again later."},
        headers={"cache-control": "no-store"},
    )


def install_error_handlers(app: FastAPI) -> None:
    """Replace framework defaults without overriding Solution-owned error handlers."""
    # FastAPI preinstalls HTTP and validation handlers even when none were supplied.
    if app.exception_handlers.get(HTTPException) in {None, exception_handlers.http_exception_handler}:
        app.exception_handler(HTTPException)(http_error_response)
    if app.exception_handlers.get(RequestValidationError) in {None, exception_handlers.request_validation_exception_handler}:
        app.exception_handler(RequestValidationError)(validation_error_response)
    if MissingFileError not in app.exception_handlers:
        app.exception_handler(MissingFileError)(missing_file_response)
    if Exception not in app.exception_handlers and HTTPStatus.INTERNAL_SERVER_ERROR not in app.exception_handlers:
        app.add_exception_handler(Exception, unexpected_error_response)
