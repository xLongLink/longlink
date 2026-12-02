import sqlalchemy as sa
from alembic import op

revision = "20261201_0023"
down_revision = "20261124_0022"
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Create the native public company directory."""

    # Store collector-supplied profiles and official legal form codes.
    op.create_table(
        "companies",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("uid", sa.String(12), nullable=False),
        sa.Column("name", sa.String(255), nullable=False),
        sa.Column("slug", sa.String(255), nullable=False, unique=True),
        sa.Column("ehra", sa.String(20), nullable=True, unique=True),
        sa.Column("email", sa.String(320)),
        sa.Column("phone", sa.String(100)),
        sa.Column("canton", sa.String(2)),
        sa.Column("sector", sa.String(100), nullable=True),
        sa.Column("source", sa.String(100), nullable=True),
        sa.Column("address", sa.String(2000)),
        sa.Column("website", sa.String(255)),
        sa.Column("locations", sa.JSON(), nullable=False),
        sa.Column("legal_form", sa.String(4), nullable=True),
        sa.Column("description", sa.Text()),
        sa.Column("logo", sa.LargeBinary()),
    )
    op.create_index("ix_companies_name", "companies", ["name"])
    op.create_index("ix_companies_uid", "companies", ["uid"])
    op.create_index("ix_companies_source", "companies", ["source"])


def downgrade() -> None:
    """Remove the native public company directory."""

    op.drop_table("companies")
