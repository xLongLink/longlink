import re
import gzip
import pytest
from http import HTTPStatus
from uuid import UUID
from httpx2 import AsyncClient
from longlink import CompanyDB
from sqlalchemy import delete
from src.routes import discovery
from urllib.parse import urlsplit
from src.environments import env
from src.database.session import session_scope

pytestmark = pytest.mark.usefixtures("reset_db")


async def test_company_sitemap_tracks_changes(client: AsyncClient, monkeypatch: pytest.MonkeyPatch) -> None:
    """Keep advertised ranges usable across insertions and deletions."""
    # Arrange
    monkeypatch.setattr(discovery, "RANGE_SIZE", 2)
    async with session_scope() as session:
        session.add_all(
            [
                CompanyDB(id=UUID(int=1), uid="CHE123456789", name="Café", slug="café-123", ehra="123"),
                CompanyDB(id=UUID(int=2), uid="CHE123456780", name="Beta", slug="beta"),
                CompanyDB(id=UUID(int=4), uid="CHE123456781", name="Delta", slug="delta"),
            ],
        )
        await session.commit()

    # Act
    response = await client.get("/sitemap.xml", headers={"host": "attacker.example"})
    pages, first, second = re.findall(r"<loc>([^<]+)</loc>", response.text)
    document = await client.get(urlsplit(first).path)

    # Assert
    assert pages == f"{env.PUBLIC_URL}/sitemap-pages.xml"
    assert first.startswith(f"{env.PUBLIC_URL}/sitemap-companies-")
    assert response.headers["cache-control"] == document.headers["cache-control"] == "public, max-age=3600"
    assert re.findall(r"<loc>([^<]+)</loc>", gzip.decompress(document.content).decode()) == [
        f"{env.PUBLIC_URL}/ch/caf%C3%A9-123",
        f"{env.PUBLIC_URL}/ch/beta",
    ]

    # Arrange
    async with session_scope() as session:
        await session.execute(delete(CompanyDB))
        session.add(CompanyDB(id=UUID(int=3), uid="CHE123456782", name="Gamma", slug="gamma"))
        await session.commit()

    # Act
    changed = await client.get(urlsplit(first).path)
    empty = await client.get(urlsplit(second).path)
    updated = await client.get("/sitemap.xml")

    # Assert
    assert re.findall(r"<loc>([^<]+)</loc>", gzip.decompress(changed.content).decode()) == [f"{env.PUBLIC_URL}/ch/gamma"]
    assert empty.status_code == HTTPStatus.NOT_FOUND
    static, remaining = re.findall(r"<loc>([^<]+)</loc>", updated.text)
    assert static == pages
    refreshed = await client.get(urlsplit(remaining).path)
    assert gzip.decompress(refreshed.content) == gzip.decompress(changed.content)
