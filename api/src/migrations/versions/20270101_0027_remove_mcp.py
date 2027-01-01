from alembic import op
from importlib import import_module

revision = "20270101_0027"
down_revision = "20261222_0026"
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Remove external app credentials and registrations."""
    op.drop_table("mcp_tokens")
    op.drop_table("mcp_codes")
    op.drop_table("mcp_clients")


def downgrade() -> None:
    """Recreate empty credential tables using their original migrations."""
    import_module("src.migrations.versions.20261009_0005_mcp").upgrade()
    import_module("src.migrations.versions.20261209_0025_mcp").upgrade()
