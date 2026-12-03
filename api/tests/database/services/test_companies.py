import pytest
import sqlalchemy
import sqlalchemy.exc
import sqlalchemy.event
from longlink import LegalForm
from src.database.session import session_scope
from src.models.companies import CompanyProfile, CompanySummary
from src.database.services import companies
from src.models.pagination import Pagination
from src.database.models.companies import CompanyDB


async def test_company_profiles_serialize_detached_without_loading_logos_or_references() -> None:
    """Read public profiles with bounded queries and no implicit serialization I/O."""

    # Arrange
    company = CompanyDB(
        uid="CHE123456789",
        name="Retained company",
        slug="retained-company-123",
        ehra="123",
        email="contact@example.com",
        phone="+41 44 123 45 67",
        canton="ZH",
        sector="Technology",
        source="ch",
        address="Bahnhofstrasse 1, 8001 Zürich",
        website="https://example.com",
        legal_form=LegalForm.CORPORATION,
        description="Retained description",
        locations=[{"kind": "office", "address": "Bundesplatz 1, 3011 Bern"}],
        logo=b"deferred image",
    )
    async with session_scope() as session:
        session.add_all(
            [company, CompanyDB(uid="CHE987654321", name="Retained second company", slug="retained-second-company", locations=[])]
        )
        await session.commit()
    statements: list[str] = []

    def record_query(
        _connection: sqlalchemy.Connection,
        _cursor: object,
        statement: str,
        _parameters: object,
        _context: sqlalchemy.ExecutionContext,
        _executemany: bool,
    ) -> None:
        """Record real database round trips."""

        statements.append(statement)

    # Act
    async with session_scope() as session:
        connection = await session.connection()
        sqlalchemy.event.listen(connection.sync_connection, "before_cursor_execute", record_query)
        try:
            detail = await companies.detail(session, company.slug)
            page, total = await companies.fetch(session, Pagination(page_size=2), "Retained")
            for item in [detail, *page]:
                with pytest.raises(sqlalchemy.exc.InvalidRequestError):
                    _ = item.logo
        finally:
            sqlalchemy.event.remove(connection.sync_connection, "before_cursor_execute", record_query)

    # Assert
    assert len(statements) == 3
    assert all("legal_forms" not in statement and "municipalities" not in statement for statement in statements)
    assert total == 2
    assert [item.slug for item in page] == ["retained-company-123", "retained-second-company"]
    assert detail.legal_form is LegalForm.CORPORATION
    public = CompanyProfile.model_validate(detail)
    payload = public.model_dump(mode="json")
    assert payload["ehra"] == "123"
    assert payload["legal_form"] == "Corporation (Ltd)"
    assert public.registry_url == "https://www.zefix.admin.ch/en/search/entity/list/firm/123"
    assert public.website == "https://example.com/"
    assert public.canton == "ZH"
    assert public.address == "Bahnhofstrasse 1, 8001 Zürich"
    assert [location.model_dump(exclude_none=True) for location in public.locations] == [
        {"kind": "office", "address": "Bundesplatz 1, 3011 Bern"}
    ]
    assert payload["slug"] == company.slug
    assert payload["logo"] == "/api/v1/companies/retained-company-123/logo"
    assert not {"source", "legal_seat", "legal_form_code", "logo_url"} & payload.keys()
    summary = CompanySummary.model_validate(page[0])
    assert "source" not in summary.model_dump()
    assert summary.logo == public.logo
    assert CompanyProfile.model_validate(page[0]).legal_form == "Corporation (Ltd)"
    missing = CompanyProfile.model_validate(page[1])
    assert missing.legal_form is None
    assert missing.registry_url is None
    assert missing.logo is None
    assert CompanySummary.model_validate(page[1]).logo is None


@pytest.mark.parametrize("query", ["%", "_", "\\", r"%_\/"])
async def test_company_search_matches_literal_text_across_paginated_fields(query: str) -> None:
    """Search each public field literally without broadening paginated results."""

    # Arrange
    matches = [
        CompanyDB(name=f"Alpha {query} Company", uid="CHE100", slug="alpha"),
        CompanyDB(name="Bravo Company", uid=f"CHE{query}200", slug="bravo"),
        CompanyDB(name="Charlie Company", uid="CHE300", sector=f"Sector {query} services", slug="charlie"),
    ]
    async with session_scope() as session:
        session.add_all([*matches, CompanyDB(name="Delta Company", uid="CHE400", sector="Other services", slug="delta")])
        await session.commit()

    # Act
    async with session_scope() as session:
        first, first_total = await companies.fetch(session, Pagination(page_size=2), query=query)
        second, second_total = await companies.fetch(session, Pagination(page=2, page_size=2), query=query)

    # Assert
    assert [item.slug for item in first] == ["alpha", "bravo"]
    assert [item.slug for item in second] == ["charlie"]
    assert first_total == second_total == 3
