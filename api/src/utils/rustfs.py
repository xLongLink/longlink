import json
import httpx2
import asyncio
import secrets
from http import HTTPStatus
from uuid import UUID
from hashlib import sha256
from src.utils import s3
from botocore.auth import SigV4Auth
from botocore.awsrequest import AWSRequest
from botocore.credentials import Credentials as AwsCredentials


def _access_key(solution: UUID) -> str:
    """Identify a Solution's service account across provisioning and cleanup.

    Returns:
        The stable RustFS access key.

    """
    return f"solution-{solution.hex}"


class Error(RuntimeError):
    """Describe one failed RustFS administrative request."""

    def __init__(self, status_code: int, body: str) -> None:
        """Store the HTTP failure without exposing administrative credentials."""
        super().__init__(f"RustFS administration failed with HTTP {status_code}: {body}")
        self.status_code = status_code


class RustFS:
    """Manage RustFS service accounts and hard bucket quotas over its signed admin API."""

    def __init__(self, endpoint: str, credentials: s3.Credentials, client: httpx2.AsyncClient) -> None:
        """Borrow the workflow's HTTP client without owning its transport lifetime."""
        self._endpoint = endpoint
        self._credentials = AwsCredentials(credentials.access_key, credentials.secret_key)
        self._client = client

    @staticmethod
    def policy(bucket: str, solution: UUID) -> dict[str, object]:
        """Grant a Solution service account shared reads and private-prefix access.

        Returns:
            The S3 policy allowing shared reads and access to the Solution's private prefix.

        """
        # Service-account policies are identity policies, so no bucket principal matching is required.
        arn = f"arn:aws:s3:::{bucket}"
        prefix = s3.solution_prefix(solution)
        reads = ["s3:GetObject", "s3:GetObjectVersion"]
        writes = ["s3:PutObject", "s3:DeleteObject", "s3:DeleteObjectVersion", "s3:AbortMultipartUpload", "s3:ListMultipartUploadParts"]
        statements: list[dict[str, object]] = [
            {
                "Effect": "Allow",
                "Action": reads,
                "Resource": [f"{arn}/shared", f"{arn}/shared/*", f"{arn}/{prefix.rstrip('/')}", f"{arn}/{prefix}*"],
            },
            # A Solution may modify only its own prefix.
            {"Effect": "Allow", "Action": writes, "Resource": [f"{arn}/{prefix}*"]},
            {
                "Effect": "Allow",
                "Action": ["s3:ListBucket", "s3:ListBucketVersions"],
                "Resource": [arn],
                "Condition": {"StringLike": {"s3:prefix": ["shared/*", f"{prefix}*"]}},
            },
            {"Effect": "Allow", "Action": ["s3:GetBucketLocation"], "Resource": [arn]},
        ]

        # Prevent upload-time ACL grants without relying on unsupported bucket-policy principals.
        statements.extend(
            {
                "Effect": "Deny",
                "Action": ["s3:PutObject"],
                "Resource": [f"{arn}/*"],
                "Condition": {"StringLike": {f"s3:x-amz-grant-{header}": "?*"}},
            }
            for header in ("read", "write", "read-acp", "write-acp", "full-control")
        )
        return {"Version": "2012-10-17", "Statement": statements}

    async def _request(self, method: str, path: str, payload: dict[str, object] | None = None) -> httpx2.Response:
        """Send one signed request to the native RustFS administration endpoint.

        Returns:
            The successful signed administration response.

        Raises:
            Error: If RustFS returns a non-success status.

        """
        # Sign the exact JSON body accepted by the canonical RustFS admin routes.
        body = json.dumps(payload).encode() if payload is not None else b""
        request = AWSRequest(
            method=method,
            url=f"{self._endpoint}{path}",
            data=body,
            headers={"Content-Type": "application/json", "X-Amz-Content-SHA256": sha256(body).hexdigest()},
        )
        SigV4Auth(self._credentials, "s3", s3.REGION).add_auth(request)

        # Send the signed request without merging cookies retained by the workflow's shared client.
        signed_request = httpx2.Request(method, str(request.url), content=body, headers=dict(request.headers))
        response = await self._client.send(signed_request)

        # Preserve administrative failures without interpreting unused response bodies.
        if response.is_error:
            raise Error(response.status_code, response.text)
        return response

    async def service_account(self, bucket: str, solution: UUID) -> s3.Credentials:
        """Create a stable scoped service account, replacing abandoned unpublished credentials.

        Returns:
            The generated scoped service-account credentials.

        Raises:
            Error: If creation fails for a reason other than an existing account, or replacement fails.

        """
        # A deploy retry can follow a failure before Platform secrets were persisted.
        credentials = s3.Credentials(_access_key(solution), secrets.token_hex(20))
        payload: dict[str, object] = {
            "accessKey": credentials.access_key,
            "secretKey": credentials.secret_key,
            "policy": self.policy(bucket, solution),
        }
        try:
            await self._request("PUT", "/rustfs/admin/v3/add-service-account", payload)

        # Replays may encounter the service account created by an earlier attempt.
        except Error as error:
            if error.status_code != HTTPStatus.CONFLICT and "access key is already in use" not in str(error):
                raise
            await self.revoke(solution)
            await self._request("PUT", "/rustfs/admin/v3/add-service-account", payload)

        # Reuse the deterministic service-account credentials after idempotent creation.
        return credentials

    async def revoke(self, solution: UUID) -> None:
        """Delete a Solution's deterministic service account when it exists.

        Raises:
            Error: If revocation fails for a reason other than an already absent service account.

        """
        # Missing accounts are already converged during failed provisioning and cleanup retries.
        try:
            await self._request("DELETE", f"/rustfs/admin/v3/delete-service-account?accessKey={_access_key(solution)}")

        # Revocation is idempotent when the service account is already absent.
        except Error as error:
            if error.status_code != HTTPStatus.NOT_FOUND and "service account not exist" not in str(error):
                raise

    async def quota(self, bucket: str, quota_bytes: int) -> None:
        """Apply and acknowledge the Organization's hard byte quota.

        Raises:
            Error: If quota submission fails or acknowledgement fails with a status other than temporary unavailability.
            RuntimeError: If the quota acknowledgement contains a non-object JSON value.

        """
        # RustFS fails closed while its durable usage ledger initializes, so wait for an acknowledged value.
        path = f"/rustfs/admin/v3/quota/{bucket}"
        await self._request("PUT", path, {"quota": quota_bytes, "quota_type": "HARD"})
        async with asyncio.timeout(300):
            while True:
                # Wait for RustFS to publish the requested hard quota.
                try:
                    response = await self._request("GET", path)
                except Error as error:
                    # Only temporary quota unavailability should be retried.
                    if error.status_code != HTTPStatus.SERVICE_UNAVAILABLE:
                        raise
                else:
                    if response.content:
                        current = response.json()
                        if not isinstance(current, dict):
                            msg = "RustFS administration returned a non-object response"
                            raise RuntimeError(msg)
                        if current.get("quota") == quota_bytes:
                            return
                await asyncio.sleep(2)
