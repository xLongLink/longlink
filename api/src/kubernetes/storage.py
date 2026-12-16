import base64
import httpx2
from uuid import UUID
from typing import TYPE_CHECKING
from src.utils import s3, rustfs
from contextlib import asynccontextmanager
from collections.abc import Sequence, AsyncGenerator
from src.kubernetes.resources import Secret
from src.kubernetes.forwarding import Service

if TYPE_CHECKING:
    from kubernetes.aio.dynamic import DynamicClient
    from src.database.models.computes import ComputeRegistry


class Storage:
    """Verify RustFS and reconcile Organization buckets with Solution service accounts."""

    def __init__(self, compute: "ComputeRegistry", cluster: "DynamicClient") -> None:
        """Bind controller connections without opening a transport."""
        # The controller identity owns bucket lifecycle and service-account administration.
        credentials = s3.Credentials(compute.storage_access_key, compute.storage_secret_key)
        self._storage = s3.S3(compute.storage_endpoint, credentials, compute.storage_certificate)
        self._credentials = credentials
        self._cluster = cluster

    @asynccontextmanager
    async def _tunnel(self) -> AsyncGenerator[int, None]:
        """Own the private RustFS administration tunnel for one storage workflow.

        Yields:
            The locally allocated port forwarding to RustFS administration.

        """
        # Forward the cluster service directly so administrator requests never traverse the public storage proxy.
        service = Service("rustfs-svc", namespace="rustfs", api=self._cluster)
        await service.refresh()
        async with service.portforward(9000) as port:
            yield port

    @asynccontextmanager
    async def _admin(self) -> AsyncGenerator[rustfs.RustFS, None]:
        """Own one administrative HTTP client inside the authenticated cluster tunnel's lifetime.

        Yields:
            The signed RustFS administration adapter while its HTTP client and tunnel remain open.

        """
        # Close the workflow's HTTP transport before the Kubernetes tunnel is released.
        async with self._tunnel() as port:
            client = httpx2.AsyncClient(trust_env=False, timeout=30, follow_redirects=False)
            async with client:
                yield rustfs.RustFS(f"http://127.0.0.1:{port}", self._credentials, client)

    @staticmethod
    async def controller_credentials(cluster: "DynamicClient") -> s3.Credentials:
        """Read the chart-managed RustFS administrator credentials without operator input.

        Returns:
            The decoded access key and secret key from the chart-managed Secret.

        Raises:
            TypeError: If the Secret data is not a mapping.
            ValueError: If the Secret lacks nonempty, correctly encoded RustFS credentials.

        """
        # The chart creates and owns this Secret; the administrator only supplies cluster access.
        secret = Secret("longlink-rustfs", namespace="rustfs", api=cluster)
        await secret.refresh()
        data = secret.raw.get("data", {})
        if not isinstance(data, dict):
            msg = "rustfs/longlink-rustfs must contain RUSTFS credentials"
            raise TypeError(msg)

        # Decode the opaque Secret entries validated at the cluster boundary.
        try:
            access_key = base64.b64decode(data["RUSTFS_ACCESS_KEY"], validate=True).decode("utf-8")
            secret_key = base64.b64decode(data["RUSTFS_SECRET_KEY"], validate=True).decode("utf-8")
        except (KeyError, ValueError, UnicodeDecodeError) as exc:
            msg = "rustfs/longlink-rustfs must contain RUSTFS credentials"
            raise ValueError(msg) from exc

        # Empty decoded credentials are invalid even when the Secret keys exist.
        if not access_key or not secret_key:
            msg = "rustfs/longlink-rustfs must contain RUSTFS credentials"
            raise ValueError(msg)
        return s3.Credentials(access_key, secret_key)

    async def verify(self) -> None:
        """Verify public S3 credentials, then readiness through the Kubernetes tunnel."""
        # List buckets through the bound controller connection to prove credential validity.
        async with self._storage.client() as client:
            await client.list_buckets()

        # Release the readiness HTTP client before closing its tunnel.
        async with self._tunnel() as port:
            client = httpx2.AsyncClient(trust_env=False, timeout=5.0, follow_redirects=False)
            async with client:
                response = await client.get(f"http://127.0.0.1:{port}/health/ready")
                response.raise_for_status()

    @staticmethod
    def bucket_name(organization: UUID) -> str:
        """Resolve an Organization bucket name without provisioning it.

        Returns:
            The deterministic bucket name for the Organization UUID.

        """
        return f"longlink-{organization.hex}"

    async def service_account(self, organization: UUID, solution: UUID) -> s3.Credentials:
        """Create one Solution-scoped service account in the Organization bucket.

        Returns:
            The newly generated scoped S3 credentials.

        """
        # Keep account conflict recovery inside one transport scope.
        async with self._admin() as admin:
            return await admin.service_account(self.bucket_name(organization), solution)

    async def delete_solution(self, organization: UUID, solution: UUID) -> None:
        """Revoke one Solution service account before removing its private objects."""
        # Release the transport after the account revocation attempt.
        async with self._admin() as admin:
            await admin.revoke(solution)

        # Remove data only after revocation succeeds and its transport closes.
        await self._storage.delete_prefix(self.bucket_name(organization), s3.solution_prefix(solution))

    async def apply(self, organization: UUID, *, quota_bytes: int) -> None:
        """Create an Organization bucket and apply its RustFS hard byte quota.

        Raises:
            ValueError: If quota is nonpositive or below current object usage.

        """
        # Organization boundaries are direct deterministic buckets, not Kubernetes claim resources.
        name = self.bucket_name(organization)
        if quota_bytes <= 0:
            msg = "File storage capacity must be positive"
            raise ValueError(msg)
        await self._storage.create_bucket(name)

        # Existing objects must fit the new file share before admitting a smaller quota.
        if await self._storage.usage(name) > quota_bytes:
            msg = "File storage capacity cannot shrink below current object usage"
            raise ValueError(msg)

        # Reuse one transport until RustFS acknowledges the hard quota.
        async with self._admin() as admin:
            await admin.quota(name, quota_bytes)

    async def delete(self, organization: UUID, solutions: Sequence[UUID]) -> None:
        """Revoke all scoped credentials and remove an Organization bucket's complete contents."""
        # Revoke every known account before data removal, including tombstoned Solutions.
        name = self.bucket_name(organization)
        if solutions:
            async with self._admin() as admin:
                # Revoke every workload credential before deleting tenant data.
                for solution in solutions:
                    await admin.revoke(solution)

        # Remove data only after all revocations succeed and their transport closes.
        await self._storage.delete(name)
