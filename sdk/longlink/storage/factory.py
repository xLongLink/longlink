import fsspec
from pathlib import Path, PurePosixPath
from longlink.storage.base import Storage, relative_path
from longlink.utils.settings import Envs
from longlink.storage.filesystem import Filesystem
from fsspec.implementations.dirfs import DirFileSystem
from fsspec.implementations.memory import MemoryFileSystem


def create_storage(settings: Envs) -> Storage:
    """Select an async backend with an isolated Solution storage scope.

    Returns
    -------
    Storage
        Environment-specific filesystem isolated beneath the configured bucket and prefix.

    Raises
    ------
    ValueError
        The bucket or prefix is unsafe, or a prefix is configured without a bucket.

    """
    # Validate configured scopes before constructing a backend.
    bucket = None
    if settings.STORAGE_BUCKET:
        try:
            bucket = PurePosixPath(relative_path(settings.STORAGE_BUCKET))
        except ValueError as exc:
            msg = "Storage buckets must be bucket names"
            raise ValueError(msg) from exc
        if len(bucket.parts) != 1:
            msg = "Storage buckets must be bucket names"
            raise ValueError(msg)
    prefix = None
    if settings.STORAGE_PREFIX:
        try:
            prefix = PurePosixPath(relative_path(settings.STORAGE_PREFIX))
        except ValueError as exc:
            msg = "Storage prefixes must be relative paths inside a bucket"
            raise ValueError(msg) from exc
    if prefix is not None and bucket is None:
        msg = "Storage prefixes require a bucket"
        raise ValueError(msg)

    # Scope all backends with fsspec while keeping production network I/O native async.
    scope = bucket
    if scope is not None and prefix is not None:
        scope /= prefix
    if settings.ENV == "production":
        backend = fsspec.filesystem(
            "s3",
            asynchronous=True,
            endpoint_url=settings.STORAGE_ENDPOINT_URL,
            key=settings.STORAGE_USERNAME,
            secret=settings.STORAGE_PASSWORD,
            client_kwargs={"region_name": settings.STORAGE_REGION},
            config_kwargs={"s3": {"addressing_style": "path"}},
            skip_instance_cache=True,
        )
        filesystem = DirFileSystem(path=scope.as_posix() if scope else "", fs=backend, asynchronous=True, skip_instance_cache=True)
        return Filesystem(filesystem, certificate=settings.STORAGE_CERTIFICATE)

    # Keep each testing filesystem's store independent.
    if settings.ENV == "testing":
        backend = MemoryFileSystem(global_store=False, skip_instance_cache=True)
        filesystem = DirFileSystem(path=scope.as_posix() if scope else "/", fs=backend, skip_instance_cache=True)
        return Filesystem(filesystem)

    # Mirror the production bucket and prefix beneath the development directory.
    root = Path.cwd() / ".storage"
    if scope is not None:
        root /= scope
    backend = fsspec.filesystem("file", auto_mkdir=True, skip_instance_cache=True)
    filesystem = DirFileSystem(path=root.resolve().as_posix(), fs=backend, skip_instance_cache=True)
    return Filesystem(filesystem)
