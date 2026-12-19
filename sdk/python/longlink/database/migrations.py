import sys
import importlib
from alembic import command
from pathlib import Path
from alembic.config import Config
from alembic.operations.ops import MigrationScript
from longlink.utils.settings import Envs

CURRENT_FILE = Path(__file__).resolve()


def migration_config(migrations_path: Path) -> Config:
    """Configure Alembic to use the packaged environment and Solution revisions.

    Returns
    -------
    Config
        Alembic configuration pointing to the SDK environment and Solution revision directory.

    """
    # Point Alembic at the SDK environment and the Solution-owned revision directory.
    config = Config()
    config.set_main_option("script_location", str(CURRENT_FILE.parent))
    config.set_main_option("path_separator", "os")
    config.set_main_option("version_locations", str(migrations_path))
    return config


def load_solution_models() -> None:
    """Load Solution model modules so metadata includes table definitions."""
    root = Path.cwd()

    # Resolve Solution packages through Python's importer while discovering their models.
    model_path = root / "src" / "models"
    previous_path = sys.path.copy()
    sys.path.insert(0, str(root))
    try:
        for py_file in sorted(py_file for py_file in model_path.rglob("*.py") if not py_file.name.startswith("__")):
            module_name = ".".join(py_file.with_suffix("").relative_to(root).parts)
            importlib.import_module(module_name)
    finally:
        # Restore the caller's import paths even if a Solution model fails to load.
        sys.path[:] = previous_path


def make_migrations() -> bool:
    """Generate new Alembic revision from metadata diff.

    Returns:
        bool: True when a new migration file is created, otherwise False.

    """
    # Load Solution models before comparing their metadata with the database.
    load_solution_models()

    # Prepare the Solution migration directory for local revision generation.
    migrations_path = Path.cwd() / "migrations"
    migrations_path.mkdir(exist_ok=True)

    # Configure Alembic to generate revisions in the Solution directory.
    cfg = migration_config(migrations_path)

    def _skip_empty_revision(_context: object, _revision: object, directives: list[MigrationScript]) -> None:
        """Skip writing a migration script when autogenerate finds no changes."""
        # Suppress revisions with no schema operations.
        if directives and all(upgrade_ops.is_empty() for upgrade_ops in directives[0].upgrade_ops_list):
            directives.clear()

    # Invoke Alembic while suppressing revisions with no schema operations.
    revisions = command.revision(cfg, autogenerate=True, process_revision_directives=_skip_empty_revision)
    return bool(revisions)


def apply_migrations() -> None:
    """Apply all pending Alembic migrations.

    Raises
    ------
    RuntimeError
        A production Solution has no committed migration revisions.

    """
    # Production images must include committed Solution migrations.
    migrations_path = Path.cwd() / "migrations"
    if Envs().ENV == "production" and all(path.name == "__init__.py" for path in migrations_path.glob("*.py")):
        msg = f"Production Solutions require migrations in {migrations_path}"
        raise RuntimeError(msg)
    migrations_path.mkdir(exist_ok=True)

    # Configure Alembic to apply revisions from the Solution directory.
    cfg = migration_config(migrations_path)

    command.upgrade(cfg, "head")


if __name__ == "__main__":
    # Kubernetes runs this module directly before starting a Solution workload.
    apply_migrations()
