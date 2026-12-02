import pytest
from src.database.session import session_scope
from src.database.services import companies
from src.models.pagination import Pagination
from src.database.models.companies import Company


@pytest.mark.parametrize("query", ["%", "_", "\\", r"%_\/"])
async def test_company_search_matches_literal_text_across_paginated_fields(query: str) -> None:
    """Search each public field literally without broadening paginated results."""

    # Arrange
    matches = [
        Company(name=f"Alpha {query} Company", uid="CHE100", slug="alpha"),
        Company(name="Bravo Company", uid=f"CHE{query}200", slug="bravo"),
        Company(name="Charlie Company", uid="CHE300", sector=f"Sector {query} services", slug="charlie"),
    ]
    async with session_scope() as session:
        session.add_all([*matches, Company(name="Delta Company", uid="CHE400", sector="Other services", slug="delta")])
        await session.commit()

    # Act
    async with session_scope() as session:
        first, first_total = await companies.fetch(session, Pagination(page_size=2), query=query)
        second, second_total = await companies.fetch(session, Pagination(page=2, page_size=2), query=query)

    # Assert
    assert [item.slug for item in first] == ["alpha", "bravo"]
    assert [item.slug for item in second] == ["charlie"]
    assert first_total == second_total == 3
