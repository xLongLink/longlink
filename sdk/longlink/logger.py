import logging
from http import HTTPStatus

UVICORN_PATH_INDEX = 2
UVICORN_STATUS_INDEX = 4


def api_access_filter(record: logging.LogRecord) -> bool:
    """Allow relevant access logs while hiding frontend and successful probe noise.

    Returns
    -------
    bool
        Whether the record should remain visible in the access log.

    """
    # Keep non-HTTP access records visible because their structure is unknown.
    if not isinstance(record.args, tuple) or len(record.args) <= UVICORN_PATH_INDEX:
        return True

    # Extract normalized request metadata from uvicorn access-log arguments.
    method = str(record.args[1]).upper()
    path = str(record.args[UVICORN_PATH_INDEX]).split("?", 1)[0]

    # Hide routine successful Platform probes while retaining failures for diagnosis.
    if path in {"/api/v1/healthz", "/api/v1/readyz"} and len(record.args) > UVICORN_STATUS_INDEX:
        status_code = record.args[UVICORN_STATUS_INDEX]
        if isinstance(status_code, int) and HTTPStatus.OK <= status_code < HTTPStatus.MULTIPLE_CHOICES:
            return False

    # Always show mutating and API requests while hiding frontend and asset requests.
    return method in {"POST", "PUT", "PATCH", "DELETE"} or path.startswith("/api/")


# Resolve the shared LongLink Solution logger without configuring its consumers.
logger = logging.getLogger("longlink")
