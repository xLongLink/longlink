import sys
import anyio
import pytest
import shutil
import sqlite3
from pathlib import Path
from contextlib import chdir, closing
from longlink.cli import init
from longlink.cli.main import app, main


@pytest.fixture
def git_executable() -> str:
    """Resolve Git before running repository setup and inspection commands.

    Returns
    -------
    str
        Absolute path to the installed Git executable.

    """
    executable = shutil.which("git")
    if executable is None:
        pytest.fail("Git is required for repository initialization tests")
    return str(Path(executable).resolve())


async def run_git(git: str, directory: Path, *arguments: str) -> str:
    """Run a bounded Git command in the target repository.

    Returns
    -------
    str
        Git's output without the trailing newline.

    """
    with anyio.fail_after(30):
        result = await anyio.run_process([git, *arguments], cwd=directory)
    return result.stdout.decode().strip()


@pytest.mark.parametrize(("folder", "project_name"), [(".", "sample"), ("sample-solution", "a"), ("numeric", "7")])
async def test_init_copies_github_project_scaffold_with_custom_name(
    tmp_path: Path,
    git_executable: str,
    folder: str,
    project_name: str,
) -> None:
    """Copy the project scaffold with requested GitHub workflows and package name."""
    with chdir(tmp_path):
        # Act
        await app.run_async(["init", "--folder", folder, "--ci", "github", "--name", project_name], result_action="return_value")

        # Assert
        target = Path.cwd() / folder
        for path in [
            "src/models",
            "src/views",
            "src/routes",
            "src/schemas",
            "src/services",
            "tests/test_app.py",
            ".github/workflows/release.yml",
            ".github/workflows/tests.yml",
        ]:
            assert (target / path).exists()
        main_source = (target / "main.py").read_text(encoding="utf-8")
        assert "app = LongLink()" in main_source
        pyproject = (target / "pyproject.toml").read_text(encoding="utf-8")

        # Generated project metadata is ready for the documented CLI workflow.
        assert f'name = "{project_name}"' in pyproject
        assert "[tool.longlink]" in pyproject
        assert 'environments = "src.envs:Env"' in pyproject
        assert not (target / "uv.lock").exists()
        assert "*.db\n" in (target / ".gitignore").read_text(encoding="utf-8")
    branch = await run_git(git_executable, target, "symbolic-ref", "--short", "HEAD")
    assert branch == "main"


@pytest.mark.parametrize("folder", [".", "sample-solution", "nested/sample-solution"])
async def test_init_preserves_existing_repository(tmp_path: Path, git_executable: str, folder: str) -> None:
    """Reuse an existing repository without changing its branch or creating a nested repository."""
    # Arrange
    await run_git(git_executable, tmp_path, "init", "--initial-branch=existing")
    target = tmp_path / folder

    # Act
    await app.run_async(["init", "--folder", str(target), "--ci", "github"], result_action="return_value")

    # Assert
    repository = await run_git(git_executable, target, "rev-parse", "--show-toplevel")
    branch = await run_git(git_executable, target, "symbolic-ref", "--short", "HEAD")
    assert Path(repository) == tmp_path
    assert branch == "existing"
    if folder != ".":
        assert not (target / ".git").exists()


async def test_init_preserves_existing_worktree(tmp_path: Path, git_executable: str) -> None:
    """Reuse a worktree without replacing its Git metadata or branch."""
    # Arrange
    repository = tmp_path / "repository"
    repository.mkdir()
    await run_git(git_executable, repository, "init", "--initial-branch=main")
    author = ("-c", "user.name=Test", "-c", "user.email=test@example.com")
    await run_git(git_executable, repository, *author, "commit", "--allow-empty", "-m", "initial")
    target = tmp_path / "worktree"
    await run_git(git_executable, repository, "worktree", "add", "-b", "existing", str(target))
    metadata = (target / ".git").read_text()

    # Act
    await app.run_async(["init", "--folder", str(target), "--ci", "github"], result_action="return_value")

    # Assert
    assert (target / ".git").read_text() == metadata
    branch = await run_git(git_executable, target, "symbolic-ref", "--short", "HEAD")
    assert branch == "existing"


def test_init_reports_missing_git(monkeypatch: pytest.MonkeyPatch, tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    """Render a missing Git executable as a CLI error."""
    # Arrange
    monkeypatch.setenv("PATH", str(tmp_path))
    target = tmp_path / "nested" / "sample-solution"

    # Act
    with pytest.raises(SystemExit) as failure:
        main(["init", "--folder", str(target), "--ci", "github"])

    # Assert
    assert failure.value.code == 1
    assert "Unable to initialize Git repository" in capsys.readouterr().err
    assert not target.parent.exists()


@pytest.mark.parametrize("folder", [".", "nested/sample-solution"])
def test_init_preserves_invalid_git_metadata(tmp_path: Path, capsys: pytest.CaptureFixture[str], folder: str) -> None:
    """Report discovery errors without initializing over an invalid repository."""
    # Arrange
    metadata = tmp_path / ".git"
    metadata.write_text("invalid repository metadata")
    target = tmp_path / folder

    # Act
    with pytest.raises(SystemExit) as failure:
        main(["init", "--folder", str(target), "--ci", "github"])

    # Assert
    assert failure.value.code == 1
    assert "Unable to initialize Git repository" in capsys.readouterr().err
    assert metadata.read_text() == "invalid repository metadata"
    assert set(tmp_path.iterdir()) == {metadata}


@pytest.mark.parametrize(
    ("command", "message"),
    [
        pytest.param("sys.exit('permission denied')", "permission denied", id="failed"),
        pytest.param("threading.Event().wait()", "Git timed out after 0.5 seconds", id="timeout"),
    ],
)
def test_init_reports_git_initialization_failure(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
    command: str,
    message: str,
) -> None:
    """Render a failed Git initialization as a CLI error."""
    # Arrange
    git = tmp_path / "git"
    git.write_text(
        f"#!{sys.executable}\n"
        "import sys, threading\n"
        "from pathlib import Path\n"
        "if sys.argv[1] == 'rev-parse' and Path.cwd() == Path(__file__).parent:\n"
        "    sys.exit('fatal: not a git repository (or any of the parent directories): .git')\n"
        "if sys.argv[1] == 'init' and Path.cwd().name == 'sample-solution':\n"
        f"    {command}\n"
        "sys.exit('unexpected Git invocation')\n",
        encoding="utf-8",
    )
    git.chmod(0o700)
    monkeypatch.setenv("PATH", str(tmp_path))
    monkeypatch.setattr(init, "GIT_TIMEOUT_SECONDS", 0.5)
    target = tmp_path / "nested" / "sample-solution"

    # Act
    with pytest.raises(SystemExit) as failure:
        main(["init", "--folder", str(target), "--ci", "github"])

    # Assert
    assert failure.value.code == 1
    error = capsys.readouterr().err
    assert "Unable to initialize Git repository" in error
    assert message in error
    assert not tuple(target.iterdir())


@pytest.mark.parametrize("conflict", ["pyproject.toml", ".github/workflows/tests.yml", "src"])
def test_init_refuses_conflicting_folder(tmp_path: Path, capsys: pytest.CaptureFixture[str], conflict: str) -> None:
    """Avoid replacing existing scaffold files in a project folder."""
    # Arrange
    target = tmp_path / "sample-solution"
    target.mkdir()
    destination = target / conflict
    destination.parent.mkdir(parents=True, exist_ok=True)
    if conflict == "src":
        destination.symlink_to(tmp_path / "outside", target_is_directory=True)
    else:
        destination.write_text("existing project", encoding="utf-8")

    # Act
    with pytest.raises(SystemExit) as failure:
        main(["init", "--folder", str(target), "--ci", "github"])

    # Assert
    assert failure.value.code == 1
    assert "Target already exists" in capsys.readouterr().err
    if conflict == "src":
        assert destination.is_symlink()
        assert not (tmp_path / "outside").exists()
    else:
        assert destination.read_text(encoding="utf-8") == "existing project"
    assert not (target / "main.py").exists()
    assert not (target / ".git").exists()


def test_init_ignores_excluded_scaffold_collisions(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    """Skip excluded scaffold directories without traversing or replacing their destinations."""
    # Arrange
    root = tmp_path / "sdk"
    scaffold = root / ".static" / "new"
    shutil.copytree(
        init.ROOT / ".static" / "new",
        scaffold,
        ignore=shutil.ignore_patterns("__pycache__", ".pytest_cache", ".ruff_cache", ".venv"),
    )
    target = tmp_path / "sample-solution"
    target.mkdir()
    for name in ("__pycache__", ".pytest_cache", ".ruff_cache", ".venv"):
        source = scaffold / "src" / name
        source.mkdir(parents=True)
        (source / "cached").write_text("scaffold cache")
        destination = target / "src" / name
        destination.mkdir(parents=True)
        (destination / "cached").write_text("existing cache")
    monkeypatch.setattr(init, "ROOT", root)
    monkeypatch.setenv("PATH", "")

    # Act
    main(["init", "--folder", str(target)])

    # Assert
    assert (target / "main.py").is_file()
    assert not (target / ".git").exists()
    for name in ("__pycache__", ".pytest_cache", ".ruff_cache", ".venv"):
        assert (target / "src" / name / "cached").read_text() == "existing cache"


@pytest.mark.parametrize("project_name", ["../invalid", "sample-", "sample.", "sample_", "-sample", ".", "_"])
def test_init_rejects_invalid_project_name_without_creating_folder(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
    project_name: str,
) -> None:
    """Reject invalid project metadata before creating the requested scaffold."""
    # Arrange
    target = tmp_path / "sample-solution"

    # Act
    with pytest.raises(SystemExit) as failure:
        main(["init", "--folder", str(target), f"--name={project_name}"])

    # Assert
    assert failure.value.code == 1
    assert f"Invalid project name: {project_name}" in capsys.readouterr().err
    assert not target.exists()


async def test_initialized_project_applies_bundled_migration_through_deployment_entrypoint(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    """Apply a generated project's initial migration through the deployment entrypoint."""
    # Arrange
    monkeypatch.setenv("LONGLINK_ENV", "development")

    target = tmp_path / "sample-solution"
    await app.run_async(["init", "--folder", str(target)], result_action="return_value")

    # Default initialization uses the folder name and omits provider-specific automation.
    assert 'name = "sample-solution"' in (target / "pyproject.toml").read_text(encoding="utf-8")
    assert not (target / ".github").exists()
    assert not (target / ".git").exists()

    # Act
    with anyio.fail_after(30):
        await anyio.run_process([sys.executable, "-m", "longlink.database.migrations"], cwd=target)

    # Assert
    with closing(sqlite3.connect(target / "dev.db")) as connection:
        tables = connection.execute(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('alembic_version', 'project', 'task', 'users') ORDER BY name",
        ).fetchall()
        revision = connection.execute("SELECT version_num FROM alembic_version").fetchone()
    assert tables == [("alembic_version",), ("task",), ("users",)]
    assert revision == ("20260713_0001",)

    # Keep the bundled revision when the scaffold schema is unchanged.
    revisions = set((target / "migrations").glob("*.py"))
    with anyio.fail_after(30):
        result = await anyio.run_process([sys.executable, "-m", "longlink", "migrate"], cwd=target)
    assert set((target / "migrations").glob("*.py")) == revisions
    assert b"No migrations were created" in result.stdout
