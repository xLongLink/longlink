from sqlmodel import SQLModel
from sqlalchemy import Table, inspect
from src.database.models.base import PlatformModel
from src.database.models.organizations import Organization


def test_platform_metadata_is_isolated_from_solution_metadata() -> None:
    """Keep Platform models separate from a Solution's own schema."""
    # Assert
    assert PlatformModel.metadata is not SQLModel.metadata
    table = inspect(Organization).local_table
    assert isinstance(table, Table)
    assert PlatformModel.metadata.tables["organizations"] is table
    assert "organizations" not in SQLModel.metadata.tables
