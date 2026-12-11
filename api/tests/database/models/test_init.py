import pytest
from longlink import CompanyDB
from sqlmodel import SQLModel
from sqlalchemy import Table, inspect
from src.database.models.base import PlatformModel

pytestmark = pytest.mark.no_db


def test_platform_metadata_is_isolated_from_solution_metadata() -> None:
    """Keep Platform models separate from a Solution's own schema."""
    # Assert
    assert PlatformModel.metadata is not SQLModel.metadata
    company_table = inspect(CompanyDB).local_table
    assert isinstance(company_table, Table)
    assert company_table.metadata is PlatformModel.metadata
    assert issubclass(CompanyDB, PlatformModel)
    assert PlatformModel.metadata.tables["companies"] is company_table
    assert "companies" not in SQLModel.metadata.tables
