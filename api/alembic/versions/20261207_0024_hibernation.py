"""Track database inactivity and hibernation state."""

import sqlalchemy as sa
from alembic import op

revision = "20261207_0024"
down_revision = "20261201_0023"
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Give existing Organizations a fresh inactivity grace period."""
    # Use migration time, not historic creation time, for the initial grace period.
    with op.batch_alter_table("organizations") as batch:
        batch.add_column(sa.Column("last_active_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False))
        batch.drop_constraint("database_state_enum", type_="check")
        batch.create_check_constraint("database_state_enum", "database_state IN ('available', 'failed', 'sleeping', 'waking')")


def downgrade() -> None:
    """Remove activity tracking only after sleeping databases have been resumed.

    Raises:
        RuntimeError: If any Organization database remains sleeping or waking.

    """
    # Downgrading must not leave a sleeping database marked available.
    connection = op.get_bind()
    if connection.scalar(sa.text("SELECT 1 FROM organizations WHERE database_state IN ('sleeping', 'waking') LIMIT 1")):
        msg = "Wake sleeping Organizations before downgrading"
        raise RuntimeError(msg)
    with op.batch_alter_table("organizations") as batch:
        batch.drop_constraint("database_state_enum", type_="check")
        batch.create_check_constraint("database_state_enum", "database_state IN ('available', 'failed')")
        batch.drop_column("last_active_at")
