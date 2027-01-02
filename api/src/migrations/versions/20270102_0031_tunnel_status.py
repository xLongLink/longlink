import sqlalchemy
from alembic import op

revision = "20270102_0031"
down_revision = "20270102_0030"
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Keep existing heartbeats compatible with the new tunnel states."""
    op.add_column("workstations", sqlalchemy.Column("status", sqlalchemy.String(12), nullable=False, server_default="online"))


def downgrade() -> None:
    """Return to timestamp-only heartbeat tracking."""
    op.drop_column("workstations", "status")
