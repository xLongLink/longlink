from fastapi import HTTPException
from sqlmodel import col
from sqlalchemy import or_, func, select
from sqlalchemy.orm import defer
from collections.abc import Sequence
from src.database.types import attr
from src.models.pagination import Pagination
from sqlalchemy.ext.asyncio import AsyncSession
from src.database.models.companies import Company


async def fetch(session: AsyncSession, pagination: Pagination, query: str | None) -> tuple[Sequence[Company], int]:
    """List public companies using a stable name and identity ordering."""

    # Search literal text rather than interpreting SQL wildcard input.
    statement = select(Company).options(defer(attr(Company.logo), raiseload=True))
    if query:
        text = query.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        statement = statement.where(
            or_(
                col(Company.name).ilike(f"%{text}%", escape="\\"),
                col(Company.uid).ilike(f"%{text}%", escape="\\"),
                col(Company.sector).ilike(f"%{text}%", escape="\\"),
            )
        )

    # Count before applying deterministic pagination.
    total = await session.scalar(select(func.count()).select_from(statement.subquery()))
    result = await session.scalars(
        statement.order_by(func.lower(col(Company.name)), col(Company.id)).offset(pagination.offset).limit(pagination.page_size)
    )
    return result.all(), total or 0


async def detail(session: AsyncSession, slug: str) -> Company:
    """Find an exact slug, EHRA identity, or unambiguous Swiss UID alias."""

    # Canonical slugs take precedence over every alias.
    statement = select(Company).options(defer(attr(Company.logo), raiseload=True))
    result = await session.scalars(statement.where(col(Company.slug) == slug))
    company = result.one_or_none()
    if company is not None:
        return company

    # EHRA is unique, while historical UID aliases may identify multiple companies.
    uid = slug.upper().replace("-", "").replace(".", "")
    condition = col(Company.ehra) == slug if slug.isascii() and slug.isdecimal() else col(Company.uid) == uid
    result = await session.scalars(statement.where(condition).limit(2))
    matches = result.all()
    if len(matches) > 1:
        raise HTTPException(status_code=409, detail="Company UID is ambiguous; use a company slug or EHRA ID")
    company = matches[0] if matches else None
    if company is None:
        raise HTTPException(status_code=404, detail="Company not found")
    return company


async def logo(session: AsyncSession, slug: str) -> bytes:
    """Read imported WebP image bytes."""

    # Missing companies and companies without a logo share one response.
    result = await session.scalars(select(col(Company.logo)).where(col(Company.slug) == slug))
    data = result.one_or_none()
    if data is None:
        raise HTTPException(status_code=404, detail="Company logo not found")
    return data
