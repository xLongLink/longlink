import pytest
from longlink import Company, PlatformModel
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
    assert Company.__table__.metadata is PlatformModel.metadata
    assert issubclass(Company, PlatformModel)
    assert companies.Company is Company
    assert models.metadata.tables["companies"] is Company.__table__
    assert "companies" not in SQLModel.metadata.tables
