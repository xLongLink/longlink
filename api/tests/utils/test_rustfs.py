import httpx2
import pytest
import contextlib
from http import HTTPStatus
from uuid import uuid4
from src.utils import s3
from collections.abc import Callable
from src.utils.rustfs import Error, RustFS


def create_client(handler: Callable[[httpx2.Request], httpx2.Response]) -> httpx2.AsyncClient:
    """Create an isolated client for signed administrative requests.

    Returns:
        A real HTTP client using the supplied mock transport with proxies and redirects disabled.

    """
    # Keep transport configuration consistent without sharing client state.
    transport = httpx2.MockTransport(handler)
    return httpx2.AsyncClient(transport=transport, trust_env=False, timeout=30, follow_redirects=False)


def test_policy_scopes_solution_access_and_denies_acl_grants() -> None:
    """Scope object access and bucket listing while denying ACL grants."""
    # Arrange
    solution = uuid4()

    # Act
    policy = RustFS.policy("org-bucket", solution)

    # Assert
    assert policy["Version"] == "2012-10-17"
    statements = policy["Statement"]
    assert isinstance(statements, list)
    reads = next(statement for statement in statements if statement["Effect"] == "Allow" and "s3:GetObject" in statement["Action"])
    writes = next(statement for statement in statements if statement["Effect"] == "Allow" and "s3:PutObject" in statement["Action"])
    prefix = f"arn:aws:s3:::org-bucket/solutions/{solution.hex}"
    assert reads["Resource"] == ["arn:aws:s3:::org-bucket/shared", "arn:aws:s3:::org-bucket/shared/*", prefix, f"{prefix}/*"]
    assert writes["Resource"] == [f"{prefix}/*"]

    # Prevent upload-time ACL grants from widening Solution access.
    denies = [statement for statement in statements if statement["Effect"] == "Deny"]
    assert [statement["Condition"]["StringLike"] for statement in denies] == [
        {f"s3:x-amz-grant-{header}": "?*"} for header in ("read", "write", "read-acp", "write-acp", "full-control")
    ]

    # Restrict bucket listing to shared data and the Solution's own prefix.
    listing = next(statement for statement in statements if statement["Effect"] == "Allow" and "s3:ListBucket" in statement["Action"])
    assert listing["Condition"] == {"StringLike": {"s3:prefix": ["shared/*", f"solutions/{solution.hex}/*"]}}


async def test_service_account_replaces_abandoned_credentials() -> None:
    """Retry account creation after revoking a conflicting abandoned account."""
    # Arrange
    solution = uuid4()
    calls: list[str] = []

    responses = iter([httpx2.Response(409, text="access key is already in use"), httpx2.Response(200), httpx2.Response(200, json={})])

    def respond(request: httpx2.Request) -> httpx2.Response:
        """Return a conflict followed by successful revocation and creation.

        Returns:
            The next configured response in the account-replacement sequence.

        """
        assert request.url.scheme == "https"
        assert request.url.host == "storage.example.com"
        calls.append(f"{request.method} {request.url.raw_path.decode()}")
        return next(responses)

    client = create_client(respond)

    # Act through the real HTTP client lifecycle around administrative requests.
    async with client:
        storage = RustFS("https://storage.example.com", s3.Credentials("owner", "secret"), client)
        credentials = await storage.service_account("org-bucket", solution)

    # Assert
    assert credentials.access_key == f"solution-{solution.hex}"
    assert calls == [
        "PUT /rustfs/admin/v3/add-service-account",
        f"DELETE /rustfs/admin/v3/delete-service-account?accessKey=solution-{solution.hex}",
        "PUT /rustfs/admin/v3/add-service-account",
    ]


async def test_service_account_reraises_unexpected_error() -> None:
    """Surface administrative failures instead of revoking unrelated credentials."""
    # Arrange
    requests: list[tuple[str, str]] = []

    def respond(request: httpx2.Request) -> httpx2.Response:
        """Simulate an administrative outage.

        Returns:
            A status-500 administration response with an internal-error body.

        """
        assert request.url.scheme == "https"
        assert request.url.host == "storage.example.com"
        requests.append((request.method, request.url.raw_path.decode()))
        return httpx2.Response(500, text="internal error")

    client = create_client(respond)

    # Act
    async with client:
        storage = RustFS("https://storage.example.com", s3.Credentials("owner", "secret"), client)
        with pytest.raises(Error) as captured:
            await storage.service_account("org-bucket", uuid4())

    # Assert
    assert captured.value.status_code == HTTPStatus.INTERNAL_SERVER_ERROR
    assert str(captured.value) == "RustFS administration failed with HTTP 500: internal error"
    assert requests == [("PUT", "/rustfs/admin/v3/add-service-account")]


REVOKE_ERROR_CASES = [
    pytest.param(404, "service account not exist", True, id="missing-account"),
    pytest.param(500, "internal error", False, id="unexpected-error"),
]


@pytest.mark.parametrize(("status_code", "message", "ignored"), REVOKE_ERROR_CASES)
async def test_revoke_handles_administrative_errors(status_code: int, message: str, *, ignored: bool) -> None:
    """Tolerate missing accounts while preserving unexpected revocation errors."""
    # Arrange
    solution = uuid4()
    requests: list[tuple[str, str]] = []

    def respond(request: httpx2.Request) -> httpx2.Response:
        """Record the revocation request and return the configured error.

        Returns:
            The configured revocation failure status and body.

        """
        assert request.url.scheme == "https"
        assert request.url.host == "storage.example.com"
        requests.append((request.method, request.url.raw_path.decode()))
        return httpx2.Response(status_code, text=message)

    client = create_client(respond)

    # Act
    expectation = (
        contextlib.nullcontext()
        if ignored
        else pytest.raises(
            Error,
            check=lambda exception: (
                exception.status_code == status_code
                # Provider errors retain their bounded administrative error message.
                and str(exception) == f"RustFS administration failed with HTTP {status_code}: {message}"
            ),
        )
    )
    async with client:
        storage = RustFS("https://storage.example.com", s3.Credentials("owner", "secret"), client)

        # Exercise revocation against the controlled administrative response.
        with expectation:
            await storage.revoke(solution)

    # Assert
    assert requests == [("DELETE", f"/rustfs/admin/v3/delete-service-account?accessKey=solution-{solution.hex}")]
