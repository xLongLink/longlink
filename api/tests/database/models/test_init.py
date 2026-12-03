import pytest
from longlink import CompanyDB, PlatformModel
from sqlmodel import SQLModel
from src.database import models
from src.database.models import base, companies

pytestmark = pytest.mark.no_db


def test_platform_metadata_is_isolated_from_solution_metadata() -> None:
    """Keep Platform models separate from a Solution's own schema."""

    # Assert
    assert models.metadata is not SQLModel.metadata
    assert base.PlatformModel is PlatformModel
    assert models.metadata is PlatformModel.metadata
    assert CompanyDB.__table__.metadata is PlatformModel.metadata
    assert issubclass(CompanyDB, PlatformModel)
    assert companies.CompanyDB is CompanyDB
    assert models.metadata.tables["companies"] is CompanyDB.__table__
    assert "companies" not in SQLModel.metadata.tables
