import sqlalchemy as sa
from alembic import op
from importlib import import_module

revision = "20261222_0026"
down_revision = "20261209_0025"
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Retire the native directory.

    Raises:
        RuntimeError: If company profiles still need to be moved.

    """
    if op.get_bind().scalar(sa.select(1).select_from(sa.table("companies")).limit(1)):
        msg = "Export and clear the companies table before retiring the directory."
        raise RuntimeError(msg)
    op.drop_table("companies")


def downgrade() -> None:
    """Recreate the empty directory using its original schema."""
    import_module("src.migrations.versions.20261201_0023_companies").upgrade()
