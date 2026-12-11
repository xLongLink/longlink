from pathlib import PurePosixPath


def relative_path(path: str) -> str:
    """Reject object paths that could escape the configured storage scope.

    Returns
    -------
    str
        Validated relative object key in POSIX form.

    Raises
    ------
    ValueError
        The path is empty, absolute, or contains unsafe traversal or separator syntax.

    """
    value = PurePosixPath(path)
    if not value.parts or value.is_absolute() or ".." in value.parts or "\\" in path or "\x00" in path:
        msg = "Storage paths must be relative paths inside the Solution"
        raise ValueError(msg)
    return value.as_posix()
