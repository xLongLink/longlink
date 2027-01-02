import sqlalchemy
from alembic import op

revision = "20270102_0032"
down_revision = "20270102_0031"
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Retain the owner's workstation name until pairing."""
    op.add_column("workstations", sqlalchemy.Column("pending_name", sqlalchemy.String(255), nullable=True))


def downgrade() -> None:
    """Discard unpaired workstation names."""
    op.drop_column("workstations", "pending_name")
