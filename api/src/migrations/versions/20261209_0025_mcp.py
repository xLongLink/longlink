import sqlalchemy as sa
from alembic import op

revision = "20261209_0025"
down_revision = "20261207_0024"
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Replace unused per-Solution credentials with explicit platform connector grants."""
    for table in ("mcp_codes", "mcp_tokens"):
        op.execute(sa.delete(sa.table(table)))
        foreign_key = next(
            constraint["name"]
            for constraint in sa.inspect(op.get_bind()).get_foreign_keys(table)
            if constraint["constrained_columns"] == ["solution_id"]
        )
        with op.batch_alter_table(table, naming_convention={"fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s"}) as batch:
            batch.drop_constraint(foreign_key or f"fk_{table}_solution_id_solutions", type_="foreignkey")
            batch.drop_column("solution_id")
            batch.add_column(sa.Column("organization_id", sa.Uuid(), nullable=False))
            batch.add_column(sa.Column("solution_ids", sa.JSON(), nullable=False))
            batch.create_foreign_key(
                f"fk_{table}_organization_id_organizations",
                "organizations",
                ["organization_id"],
                ["id"],
                ondelete="CASCADE",
            )


def downgrade() -> None:
    """Discard platform grants before restoring the old audience binding."""
    for table in ("mcp_codes", "mcp_tokens"):
        op.execute(sa.delete(sa.table(table)))
        with op.batch_alter_table(table) as batch:
            batch.drop_constraint(f"fk_{table}_organization_id_organizations", type_="foreignkey")
            batch.drop_column("organization_id")
            batch.drop_column("solution_ids")
            batch.add_column(sa.Column("solution_id", sa.Uuid(), nullable=False))
            batch.create_foreign_key(f"fk_{table}_solution_id_solutions", "solutions", ["solution_id"], ["id"])
