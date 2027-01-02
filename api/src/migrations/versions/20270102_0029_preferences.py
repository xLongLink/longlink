import sqlalchemy
from alembic import op

revision = "20270102_0029"
down_revision = "20270101_0028"
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Start existing users with no editor overrides."""
    op.add_column("users", sqlalchemy.Column("preferences", sqlalchemy.JSON(), nullable=False, server_default=sqlalchemy.text("('{}')")))


def downgrade() -> None:
    """Remove saved editor preferences."""
    op.drop_column("users", "preferences")
