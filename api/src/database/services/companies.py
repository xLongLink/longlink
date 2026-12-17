from uuid import UUID
from fastapi import HTTPException
from longlink import CompanyDB
from sqlmodel import col
from sqlalchemy import or_, func, select
from sqlalchemy.orm import defer
from collections.abc import Sequence, AsyncIterator, AsyncGenerator
from src.database.types import attr
from src.models.pagination import Pagination
from sqlalchemy.ext.asyncio import AsyncSession


async def sitemap_ranges(session: AsyncSession, size: int) -> AsyncIterator[tuple[UUID, UUID]]:
    """Seek through the primary key index without reading profiles.

    Yields:
        Inclusive ranges covering the UUID space when companies exist.

    """
    key = col(CompanyDB.id)
    statement = select(key).order_by(key).limit(1)
    if await session.scalar(statement) is None:
        return
    start = UUID(int=0)
    while True:
        boundary = await session.scalar(statement.where(key >= start).offset(size))
        if boundary is None:
            yield start, UUID(int=(1 << 128) - 1)
            return
        yield start, UUID(int=boundary.int - 1)
        start = boundary


async def slugs(session: AsyncSession, start: UUID, end: UUID, limit: int) -> AsyncGenerator[str]:
    """Stream one sitemap range without loading profiles or logos.

    Yields:
        Canonical company slugs in primary-key order.

    """
    key = col(CompanyDB.id)
    statement = select(col(CompanyDB.slug)).where(key.between(start, end)).order_by(key).limit(limit)
    result = await session.stream_scalars(statement.execution_options(yield_per=2000))
    try:
        async for slug in result:
            yield slug
    finally:
        await result.close()


async def fetch(session: AsyncSession, pagination: Pagination, query: str | None) -> tuple[Sequence[CompanyDB], int]:
    """List public companies using a stable name and identity ordering.

    Returns:
        The requested company page and total matching count.

    """
    # Search literal text rather than interpreting SQL wildcard input.
    statement = select(CompanyDB).options(defer(attr(CompanyDB.logo), raiseload=True))
    if query:
        statement = statement.where(
            or_(
                col(CompanyDB.name).icontains(query, autoescape=True),
                col(CompanyDB.uid).icontains(query, autoescape=True),
                col(CompanyDB.sector).icontains(query, autoescape=True),
            ),
        )

    # Count before applying deterministic pagination.
    count_result = await session.execute(statement.with_only_columns(func.count(), maintain_column_froms=True))
    result = await session.scalars(
        statement.order_by(func.lower(col(CompanyDB.name)), col(CompanyDB.id)).offset(pagination.offset).limit(pagination.page_size),
    )
    return result.all(), count_result.scalar_one()


async def detail(session: AsyncSession, slug: str) -> CompanyDB:
    """Find an exact slug, EHRA identity, or unambiguous Swiss UID alias.

    Returns:
        The uniquely identified company.

    Raises:
        HTTPException: With status 404 for no match or 409 for an ambiguous UID.

    """
    # Canonical slugs take precedence over every alias.
    statement = select(CompanyDB).options(defer(attr(CompanyDB.logo), raiseload=True))
    result = await session.scalars(statement.where(col(CompanyDB.slug) == slug))
    company = result.one_or_none()
    if company is not None:
        return company

    # EHRA is unique, while historical UID aliases may identify multiple companies.
    uid = slug.upper().replace("-", "").replace(".", "")
    condition = col(CompanyDB.ehra) == slug if slug.isascii() and slug.isdecimal() else col(CompanyDB.uid) == uid
    result = await session.scalars(statement.where(condition).limit(2))
    matches = result.all()
    if len(matches) > 1:
        raise HTTPException(status_code=409, detail="Company UID is ambiguous; use a company slug or EHRA ID")
    if not matches:
        raise HTTPException(status_code=404, detail="Company not found")
    return matches[0]


async def logo(session: AsyncSession, slug: str) -> bytes:
    """Read imported WebP image bytes.

    Returns:
        The company's stored WebP logo bytes.

    Raises:
        HTTPException: With status 404 if the company has no imported logo.

    """
    # Missing companies and companies without a logo share one response.
    result = await session.scalars(select(col(CompanyDB.logo)).where(col(CompanyDB.slug) == slug))
    data = result.one_or_none()
    if data is None:
        raise HTTPException(status_code=404, detail="Company logo not found")
    return data
