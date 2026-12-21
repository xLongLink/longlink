import os
import re
import anyio
import shutil
import cyclopts
import importlib.metadata
from enum import StrEnum
from typing import Annotated
from pathlib import Path
from longlink.cli import errors
from collections.abc import Callable
from longlink.constants import ROOT

GIT_TIMEOUT_SECONDS = 30


class Provider(StrEnum):
    """Supported automation providers, matched case-insensitively by Cyclopts."""

    GITHUB = "github"


def _validate_scaffold(scaffold: Path, target: Path, ignore: Callable[[str, list[str]], set[str]] | None) -> None:
    """Reject scaffold collisions without following destination symlinks.

    Raises
    ------
    errors.Error
        A scaffold destination already exists or would traverse a destination symlink.

    """
    for directory, directories, files in os.walk(scaffold):
        ignored = ignore(directory, directories + files) if ignore else set()
        directories[:] = [name for name in directories if name not in ignored]
        for name in directories + files:
            if name in ignored:
                continue
            source = Path(directory) / name
            destination = target / source.relative_to(scaffold)
            if destination.is_symlink() or (destination.exists() and (source.is_file() or not destination.is_dir())):
                msg = f"Target already exists: {destination}"
                raise errors.Error(msg)


async def _initialize_repository(target: Path, git: str) -> None:
    """Reuse an enclosing Git repository or initialize the target on main.

    Raises
    ------
    errors.Error
        Git cannot inspect or initialize the repository.

    """
    ancestor = anyio.Path(target)
    while not await ancestor.exists():
        ancestor = ancestor.parent
    with anyio.fail_after(GIT_TIMEOUT_SECONDS):
        result = await anyio.run_process([git, "rev-parse", "--git-dir"], cwd=ancestor, check=False, env=os.environ | {"LC_ALL": "C"})
    if result.returncode and result.stderr.startswith(b"fatal: not a git repository (or any"):
        await anyio.Path(target).mkdir(parents=True, exist_ok=True)
        with anyio.fail_after(GIT_TIMEOUT_SECONDS):
            result = await anyio.run_process([git, "init", "--initial-branch=main"], cwd=target, check=False)
    if result.returncode:
        detail = result.stderr.decode(errors="replace").strip() or f"Git exited with code {result.returncode}"
        msg = f"Unable to initialize Git repository: {detail}"
        raise errors.Error(msg)


def _scaffolds(target: Path, ci_provider: Provider | None) -> list[tuple[Path, Callable[[str, list[str]], set[str]] | None]]:
    """Plan scaffolds and reject destination conflicts before any writes.

    Returns
    -------
    list[tuple[Path, Callable[[str, list[str]], set[str]] | None]]
        Source directories and their copy exclusions.

    Raises
    ------
    errors.Error
        The destination is not a directory or conflicts with a scaffold.

    """
    project_scaffold = ROOT / ".static" / "new"
    scaffolds = [(project_scaffold, shutil.ignore_patterns("__pycache__", ".pytest_cache", ".ruff_cache", ".venv"))]
    if ci_provider == Provider.GITHUB:
        scaffolds.append((ROOT / ".static" / "ci" / "github", None))
    if target.is_symlink() or (target.exists() and not target.is_dir()):
        msg = f"Target is not a directory: {target}"
        raise errors.Error(msg)
    if target.exists():
        for scaffold, ignore in scaffolds:
            _validate_scaffold(scaffold, target, ignore)
    return scaffolds


async def init_command(
    *,
    folder: str | None = None,
    project_name: Annotated[str | None, cyclopts.Parameter(name="--name")] = None,
    ci_provider: Annotated[Provider | None, cyclopts.Parameter(name="--ci")] = None,
) -> None:
    """Initialize a new LongLink project.

    Parameters
    ----------
    folder
        Folder to initialize. Prompts when omitted; press Enter for the current directory.
    project_name
        Project name. Defaults to the folder name.
    ci_provider
        Add CI/CD provider files. Currently supported: github.

    Raises
    ------
    errors.Error
        The project name or target is invalid, Git is unavailable, or repository initialization fails.

    """
    # Prompt only when the caller did not supply a target directory.
    if folder is None:
        folder = await anyio.to_thread.run_sync(input, "Enter folder name [.]: ") or "."

    # Resolve the requested target directory.
    target = Path(folder)
    project_name = project_name or (await anyio.Path(target).resolve()).name

    # Keep generated package metadata compatible with Python package conventions.
    if not re.fullmatch(r"[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?", project_name):
        msg = f"Invalid project name: {project_name}"
        raise errors.Error(msg)

    scaffolds = _scaffolds(target, ci_provider)

    # Establish Git readiness before writing any scaffold files.
    if ci_provider == Provider.GITHUB:
        git = shutil.which("git")
        if git is None:
            msg = "Unable to initialize Git repository: Git is required"
            raise errors.Error(msg)
        try:
            await _initialize_repository(target, git)
        except TimeoutError as error:
            msg = f"Unable to initialize Git repository: Git timed out after {GIT_TIMEOUT_SECONDS} seconds"
            raise errors.Error(msg) from error
        except OSError as error:
            msg = f"Unable to initialize Git repository: {error}"
            raise errors.Error(msg) from error

    # Copy the validated plan with the same exclusions used during collision checks.
    for scaffold, ignore in scaffolds:
        shutil.copytree(scaffold, target, ignore=ignore, dirs_exist_ok=True)

    # Set the generated project metadata before resolving its dependencies.
    pyproject = target / "pyproject.toml"
    pyproject.write_text(pyproject.read_text(encoding="utf-8").replace("__PROJECT_NAME__", project_name), encoding="utf-8")

    # Stamp the generated instructions with the installed SDK version.
    agents = target / "AGENTS.md"
    agents.write_text(agents.read_text(encoding="utf-8").replace("<version>", importlib.metadata.version("longlink")), encoding="utf-8")
