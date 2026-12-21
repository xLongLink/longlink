import pytest
from http import HTTPStatus
from httpx2 import AsyncClient
from longlink import CompanyDB
from src.database.session import session_scope

pytestmark = pytest.mark.usefixtures("reset_db")


async def test_company_logo_serves_stored_webp_from_public_profile(client: AsyncClient) -> None:
    """Resolve an EHRA alias and serve its canonical logo without authentication."""
    # Arrange
    image = bytes.fromhex("52494646220000005745425056503820160000003001009d012a010001000ec0fe25a400037000000000")
    company = CompanyDB(uid="CHE123456789", name="Company", slug="company-123", ehra="123", logo=image)
    async with session_scope() as session:
        session.add(company)
        await session.commit()

    # Act
    profile = await client.get("/api/v1/companies/123")
    assert profile.status_code == HTTPStatus.OK
    payload = profile.json()
    response = await client.get(payload["logo"])

    # Assert
    assert payload["slug"] == "company-123"
    assert payload["logo"] == "/api/v1/companies/company-123/logo"
    assert response.status_code == HTTPStatus.OK
    assert response.content == image
    assert response.headers["content-type"] == "image/webp"
    assert response.headers["x-content-type-options"] == "nosniff"


@pytest.mark.parametrize("slug", ["without-logo", "missing-company"])
async def test_company_logo_returns_not_found_for_absent_images(client: AsyncClient, slug: str) -> None:
    """Give the same not-found response for absent companies and absent logos."""
    # Arrange
    company = CompanyDB(uid="CHE123456789", name="Without logo", slug="without-logo")
    async with session_scope() as session:
        session.add(company)
        await session.commit()

    # Act
    response = await client.get(f"/api/v1/companies/{slug}/logo")

    # Assert
    assert response.status_code == HTTPStatus.NOT_FOUND
    assert response.json() == {"detail": "Company logo not found"}
