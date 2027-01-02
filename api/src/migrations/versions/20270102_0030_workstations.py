import sqlalchemy
from alembic import op

revision = "20270102_0030"
down_revision = "20270102_0029"
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Persist account workstation registrations."""
    op.create_table(
        "workstations",
        sqlalchemy.Column("id", sqlalchemy.Uuid(), primary_key=True),
        sqlalchemy.Column("user_id", sqlalchemy.Uuid(), sqlalchemy.ForeignKey("users.id"), nullable=False, index=True),
        sqlalchemy.Column("credential", sqlalchemy.String(64), unique=True, nullable=False),
        sqlalchemy.Column("name", sqlalchemy.String(255), nullable=True),
        sqlalchemy.Column("seen", sqlalchemy.Integer(), nullable=False),
        sqlalchemy.Column("projects", sqlalchemy.JSON(), nullable=False),
    )


def downgrade() -> None:
    """Remove workstation registrations."""
    op.drop_table("workstations")
