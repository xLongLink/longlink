import sqlalchemy
from alembic import op

revision = "20270101_0028"
down_revision = "20270101_0027"
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Keep the composite Solution key used by member access permissions."""
    op.drop_table("solution_tags")
    op.drop_table("organization_tags")


def downgrade() -> None:
    """Recreate empty category and assignment tables."""
    op.create_table(
        "organization_tags",
        sqlalchemy.Column("id", sqlalchemy.Uuid(), primary_key=True),
        sqlalchemy.Column(
            "organization_id",
            sqlalchemy.Uuid(),
            sqlalchemy.ForeignKey("organizations.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sqlalchemy.Column("name", sqlalchemy.String(64), nullable=False),
        sqlalchemy.Column("position", sqlalchemy.Integer(), nullable=False, server_default="0"),
        sqlalchemy.Column(
            "icon",
            sqlalchemy.Enum(
                "tag",
                "book-open",
                "users",
                "folder",
                "layers",
                "wrench",
                "calendar",
                "building-2",
                "chart-no-axes-combined",
                "app-window",
                "briefcase-business",
                "clipboard-list",
                name="tag_icon_enum",
                native_enum=False,
                create_constraint=True,
            ),
            nullable=False,
            server_default="tag",
        ),
        sqlalchemy.Column(
            "kind",
            sqlalchemy.Enum("all", "tag", name="tag_kind_enum", native_enum=False, create_constraint=True),
            nullable=False,
            server_default="tag",
        ),
        sqlalchemy.UniqueConstraint("organization_id", "name"),
        sqlalchemy.UniqueConstraint("organization_id", "id"),
    )
    op.create_index("ix_organization_tags_organization_id", "organization_tags", ["organization_id"])

    op.create_table(
        "solution_tags",
        sqlalchemy.Column("tag_id", sqlalchemy.Uuid(), primary_key=True),
        sqlalchemy.Column("solution_id", sqlalchemy.Uuid(), primary_key=True),
        sqlalchemy.Column("organization_id", sqlalchemy.Uuid(), nullable=False),
        sqlalchemy.Index("ix_solution_tags_organization_solution", "organization_id", "solution_id"),
        sqlalchemy.Index("ix_solution_tags_organization_tag", "organization_id", "tag_id"),
        sqlalchemy.ForeignKeyConstraint(
            ["organization_id", "solution_id"],
            ["solutions.organization_id", "solutions.id"],
            ondelete="CASCADE",
        ),
        sqlalchemy.ForeignKeyConstraint(
            ["organization_id", "tag_id"],
            ["organization_tags.organization_id", "organization_tags.id"],
            ondelete="CASCADE",
        ),
    )
