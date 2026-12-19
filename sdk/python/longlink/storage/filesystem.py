import anyio
from io import BytesIO
from s3fs import S3FileSystem
from anyio import Lock, CancelScope, to_thread
from typing import TYPE_CHECKING, BinaryIO, cast
from pathlib import Path, PurePosixPath
from contextlib import AsyncExitStack, suppress, asynccontextmanager
from s3fs.errors import translate_boto_error
from longlink.utils import paths
from collections.abc import AsyncGenerator
from longlink.storage import tls
from longlink.storage.base import File, MissingFileError
from fsspec.implementations.dirfs import DirFileSystem
from fsspec.implementations.local import LocalFileSystem
from fsspec.implementations.memory import MemoryFileSystem

if TYPE_CHECKING:
    from types_aiobotocore_s3 import S3Client
    from types_aiobotocore_s3.type_defs import CompletedPartTypeDef

PART_SIZE = 50 * 1024 * 1024


async def _upload(client: "S3Client", bucket: str, key: str, content: bytes) -> None:
    """Upload large objects in bounded parts and abort incomplete transfers."""
    if len(content) < 2 * PART_SIZE:
        await client.put_object(Bucket=bucket, Key=key, Body=content)
        return

    upload = await client.create_multipart_upload(Bucket=bucket, Key=key)
    upload_id = upload["UploadId"]
    parts: list[CompletedPartTypeDef] = []
    async with AsyncExitStack() as cleanup:
        cleanup.push_async_callback(client.abort_multipart_upload, Bucket=bucket, Key=key, UploadId=upload_id)
        for number, start in enumerate(range(0, len(content), PART_SIZE), 1):
            part = await client.upload_part(
                Bucket=bucket,
                Key=key,
                UploadId=upload_id,
                PartNumber=number,
                Body=content[start : start + PART_SIZE],
            )
            parts.append({"ETag": part["ETag"], "PartNumber": number})
        await client.complete_multipart_upload(Bucket=bucket, Key=key, UploadId=upload_id, MultipartUpload={"Parts": parts})
        cleanup.pop_all()


class Filesystem:
    """Expose scoped fsspec filesystems through the SDK's async storage contract."""

    def __init__(self, filesystem: DirFileSystem, certificate: str | None = None) -> None:
        """Retain one filesystem and adapt synchronous backends without blocking routes."""
        self.filesystem = filesystem
        self._certificate = certificate
        self._lock = Lock()
        self._stack: AsyncExitStack | None = None

    @asynccontextmanager
    async def _object(self, backend: S3FileSystem, key: str) -> AsyncGenerator[tuple["S3Client", str, str]]:
        """Scope a request to the configured bucket and translate provider errors.

        Yields
        ------
        tuple
            Shared client, bucket and scoped object key.

        """
        # Keep concurrent first requests on one native async connection pool.
        async with self._lock:
            if self._stack is None:
                async with AsyncExitStack() as stack:
                    if self._certificate is not None:
                        backend.client_kwargs["verify"] = stack.enter_context(tls.certificate_file(self._certificate))
                    session = cast("S3Client", await backend.set_session(refresh=True))
                    stack.push_async_callback(session.close)
                    self._stack = stack.pop_all()
            client = cast("S3Client", backend.s3)
        bucket, object_key, _ = backend.split_path(str(PurePosixPath(self.filesystem.path) / key))
        try:
            yield client, bucket, object_key
        except client.exceptions.ClientError as error:
            translated = translate_boto_error(error)
            raise translated from error

    async def _path(self, path: str) -> str:
        """Validate object paths before fsspec adds the configured directory prefix.

        Returns
        -------
        str
            Validated key relative to the configured filesystem root.

        Raises
        ------
        ValueError
            The resolved object path escapes the configured local storage root.

        """
        # Local symlinks must not redirect operations outside the Solution root.
        key = paths.relative_path(path)
        if isinstance(self.filesystem.fs, LocalFileSystem):
            root = Path(self.filesystem.path)
            candidate = anyio.Path(root / key)
            resolved = Path(await candidate.resolve())
            if not resolved.is_relative_to(root):
                msg = "Storage paths must be relative paths inside the Solution"
                raise ValueError(msg)
            return resolved.relative_to(root).as_posix()
        return key

    @asynccontextmanager
    async def open(self, path: str) -> AsyncGenerator[File]:
        """Open before response headers and release readers on completion or cancellation.

        Yields
        ------
        File
            Async-readable file or S3 streaming body, kept open until context exit.

        Raises
        ------
        MissingFileError
            The backend reports that the requested object is missing.

        """
        # Use s3fs's scoped client directly to own the HTTP streaming body's lifetime.
        key = await self._path(path)
        backend = self.filesystem.fs
        if isinstance(backend, S3FileSystem):
            try:
                async with self._object(backend, key) as (client, bucket, object_key):
                    result = await client.get_object(Bucket=bucket, Key=object_key)
            except FileNotFoundError as error:
                raise MissingFileError(path) from error
            body = result["Body"]
            try:
                yield body
            finally:
                body.close()
            return

        # MemoryFileSystem shares cursors, so give concurrent readers independent snapshots.
        handle: BinaryIO
        try:
            if isinstance(backend, MemoryFileSystem):
                handle = BytesIO(await to_thread.run_sync(self.filesystem.cat_file, key))
            else:
                handle = cast("BinaryIO", await to_thread.run_sync(self.filesystem.open, key, "rb"))
        except FileNotFoundError as error:
            raise MissingFileError(path) from error
        stored_file = anyio.wrap_file(handle)
        try:
            yield stored_file
        finally:
            with CancelScope(shield=True):
                await stored_file.aclose()

    async def write(self, path: str, content: bytes) -> None:
        """Create or replace bytes using the backend's async filesystem operation."""
        key = await self._path(path)
        backend = self.filesystem.fs
        with CancelScope(shield=True):
            if isinstance(backend, S3FileSystem):
                async with self._object(backend, key) as (client, bucket, object_key):
                    await _upload(client, bucket, object_key, content)
            else:
                await to_thread.run_sync(self.filesystem.pipe_file, key, content)

    async def exists(self, path: str) -> bool:
        """Check for a file without confusing denied access with absence.

        Returns
        -------
        bool
            Whether the path identifies a regular file; access errors still propagate.

        """
        key = await self._path(path)
        backend = self.filesystem.fs
        try:
            if isinstance(backend, S3FileSystem):
                async with self._object(backend, key) as (client, bucket, object_key):
                    await client.head_object(Bucket=bucket, Key=object_key)
                return True
            info = await to_thread.run_sync(self.filesystem.info, key)
        except FileNotFoundError:
            return False
        return info["type"] == "file"

    async def remove(self, path: str) -> None:
        """Remove one object without glob expansion or errors for missing files."""
        key = await self._path(path)
        backend = self.filesystem.fs
        with suppress(FileNotFoundError):
            if isinstance(backend, S3FileSystem):
                async with self._object(backend, key) as (client, bucket, object_key):
                    await client.delete_object(Bucket=bucket, Key=object_key)
            else:
                await to_thread.run_sync(self.filesystem.rm_file, key)

    async def close(self) -> None:
        """Release the S3 session or the owned testing store."""
        with CancelScope(shield=True):
            async with self._lock:
                if self._stack is not None:
                    await self._stack.aclose()
                    self._stack = None
                backend = self.filesystem.fs
                if isinstance(backend, MemoryFileSystem) and not backend.global_store:
                    backend.store.clear()
                    backend.pseudo_dirs[:] = [""]
