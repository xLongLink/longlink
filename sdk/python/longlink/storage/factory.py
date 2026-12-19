import fsspec
from pathlib import Path, PurePosixPath
from longlink.storage.base import Storage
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

    """
    # Scope all backends with fsspec while keeping production network I/O native async.
    scope = PurePosixPath(settings.STORAGE_BUCKET) if settings.STORAGE_BUCKET else None
    if scope is not None and settings.STORAGE_PREFIX:
        scope /= settings.STORAGE_PREFIX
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
