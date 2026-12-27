import aiobotocore.session
from uuid import UUID
from typing import TYPE_CHECKING
from itertools import chain, batched
from src.utils import tls
from contextlib import nullcontext, asynccontextmanager
from dataclasses import field, dataclass
from collections.abc import AsyncGenerator
from aiobotocore.config import AioConfig
from botocore.exceptions import ClientError

if TYPE_CHECKING:
    from types_aiobotocore_s3.client import S3Client
    from src.database.models.computes import ComputeRegistry
    from types_aiobotocore_s3.type_defs import ObjectIdentifierTypeDef

REGION = "us-east-1"


def bucket_name(organization: UUID) -> str:
    """Resolve the Organization's bucket name.

    Returns:
        The stable bucket name derived from the Organization UUID.

    """
    return f"longlink-{organization.hex}"


def solution_prefix(solution: UUID) -> str:
    """Resolve the private object prefix shared by authorization and lifecycle operations.

    Returns:
        The Solution's private object prefix with a trailing slash.

    """
    return f"solutions/{solution.hex}/"


@dataclass(frozen=True)
class Credentials:
    """Describe one S3 identity without exposing its secret in representations."""

    access_key: str
    secret_key: str = field(repr=False)


class S3:
    """Perform bucket-owner operations against a TLS-verified S3 endpoint."""

    def __init__(self, endpoint: str, credentials: Credentials, certificate: str | None = None) -> None:
        """Store connection settings without opening a transport."""
        # Keep transport routing separate from the signed and TLS-verified endpoint.
        self._endpoint = endpoint
        self.credentials = credentials
        self._certificate = certificate

    @classmethod
    def from_compute(cls, compute: "ComputeRegistry") -> "S3":
        """Bind the controller connection for a Compute registry.

        Returns:
            The configured storage adapter without opening a transport.

        """
        credentials = Credentials(compute.storage_access_key, compute.storage_secret_key)
        return cls(compute.storage_endpoint, credentials, compute.storage_certificate)

    @asynccontextmanager
    async def client(self) -> AsyncGenerator["S3Client"]:
        """Keep the CA file alive for the entire S3 transport lifetime.

        Yields:
            The S3 client while its transport and optional CA file remain open.

        """
        # Private CA verification follows the same lifetime as the client session.
        with tls.certificate_file(self._certificate) if self._certificate is not None else nullcontext(None) as certificate:
            verify: bool | str = certificate if certificate is not None else True

            # Bound path-style requests through the operator-configured endpoint.
            config = AioConfig(s3={"addressing_style": "path"}, connect_timeout=10, read_timeout=30)
            session = aiobotocore.session.get_session()
            async with session.create_client(
                "s3",
                endpoint_url=self._endpoint,
                region_name=REGION,
                verify=verify,
                aws_access_key_id=self.credentials.access_key,
                # Bind both credentials to this transport instead of process-global configuration.
                aws_secret_access_key=self.credentials.secret_key,
                config=config,
            ) as client:
                yield client

    async def usage(self, bucket: str) -> int:
        """Measure current object bytes without including replicas or old versions.

        Returns:
            The sum of current object sizes in bytes.

        """
        async with self.client() as client:
            return await _usage(client, bucket)

    async def prepare_bucket(self, bucket: str) -> int:
        """Create or reconcile a private Organization bucket before quota admission.

        Returns:
            Current object usage in bytes.

        Raises:
            ClientError: If creation, protection, or usage measurement fails.

        """
        # A reconciler retry owns the same bucket name and must not treat that as a failure.
        async with self.client() as client:
            try:
                await client.create_bucket(Bucket=bucket)

            # Replayed provisioning accepts an already-existing bucket.
            except ClientError as exc:
                if exc.response.get("Error", {}).get("Code") not in {"BucketAlreadyOwnedByYou", "BucketAlreadyExists"}:
                    raise

            # Reapply public-access protection on retries without swallowing configuration failures.
            await client.put_public_access_block(
                Bucket=bucket,
                PublicAccessBlockConfiguration={
                    "BlockPublicAcls": True,
                    "IgnorePublicAcls": True,
                    "BlockPublicPolicy": True,
                    "RestrictPublicBuckets": True,
                },
            )
            return await _usage(client, bucket)

    @asynccontextmanager
    async def _cleanup_client(self) -> AsyncGenerator["S3Client"]:
        """Treat an already-removed bucket as successful cleanup.

        Yields:
            The owner client for one cleanup operation.

        Raises:
            ClientError: If cleanup fails for a reason other than an absent bucket.

        """
        async with self.client() as client:
            try:
                yield client
            except ClientError as exc:
                if exc.response.get("Error", {}).get("Code") != "NoSuchBucket":
                    raise

    async def delete_prefix(self, bucket: str, prefix: str) -> None:
        """Remove uploads and all object versions after runtime credentials are revoked."""
        async with self._cleanup_client() as client:
            await _delete_prefix(client, bucket, prefix)

    async def delete(self, bucket: str) -> None:
        """Remove every object and delete one bucket through a single client session."""
        async with self._cleanup_client() as client:
            await _delete_prefix(client, bucket, "")
            await client.delete_bucket(Bucket=bucket)


async def _usage(client: "S3Client", bucket: str) -> int:
    """Measure current objects across every listing page.

    Returns:
        Total object size in bytes.

    """
    total = 0
    async for page in client.get_paginator("list_objects_v2").paginate(Bucket=bucket):
        total += sum(item.get("Size", 0) for item in page.get("Contents", []))
    return total


async def _delete_prefix(client: "S3Client", bucket: str, prefix: str) -> None:
    """Remove uploads and all object versions through an existing owner client.

    Raises:
        RuntimeError: If an upload or object-version listing omits identifiers, or an S3 delete batch reports errors.

    """
    # Abort incomplete uploads before deleting object versions under the requested prefix.
    async for page in client.get_paginator("list_multipart_uploads").paginate(Bucket=bucket, Prefix=prefix):
        for upload in page.get("Uploads", []):
            if "Key" not in upload or "UploadId" not in upload:
                msg = "S3 returned an incomplete multipart upload"
                raise RuntimeError(msg)
            await client.abort_multipart_upload(Bucket=bucket, Key=upload["Key"], UploadId=upload["UploadId"])

    # Remove every version and delete marker, not just visible objects.
    async for page in client.get_paginator("list_object_versions").paginate(Bucket=bucket, Prefix=prefix):
        versions: list[ObjectIdentifierTypeDef] = []
        for item in chain(page.get("Versions", []), page.get("DeleteMarkers", [])):
            if "Key" not in item or "VersionId" not in item:
                msg = "S3 returned an incomplete object version"
                raise RuntimeError(msg)
            versions.append({"Key": item["Key"], "VersionId": item["VersionId"]})

        # S3 accepts at most 1,000 identifiers and can report partial failures in successful responses.
        for batch in batched(versions, 1000):
            response = await client.delete_objects(Bucket=bucket, Delete={"Objects": list(batch), "Quiet": True})
            errors = response.get("Errors", [])
            if errors:
                msg = f"S3 failed to delete {len(errors)} objects"
                raise RuntimeError(msg)
