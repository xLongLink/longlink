from src import auth
from typing import Annotated
from fastapi import Path, Query, Depends, Response, APIRouter
from longlink import CompanyDB
from src.models.companies import CompanyPage, CompanyProfile
from src.database.services import companies
from src.models.pagination import Pagination

router = APIRouter(prefix="/companies")


@router.get("", response_model=CompanyPage)
async def list_companies(
    session: auth.Session,
    pagination: Annotated[Pagination, Depends()],
    q: Annotated[str | None, Query(max_length=200)] = None,
) -> dict[str, object]:
    """List public company profiles without requiring an account.

    Returns:
        Company items, total matching count, and the requested page and page size.

    """
    # Keep search and pagination bounded at the public boundary.
    items, total = await companies.fetch(session, pagination, q.strip() if q else None)
    return {"items": items, "total": total, "page": pagination.page, "page_size": pagination.page_size}


@router.get("/{slug}", response_model=CompanyProfile)
async def get_company(slug: Annotated[str, Path(max_length=255)], session: auth.Session) -> CompanyDB:
    """Return a public profile and its canonical name-based slug.

    Returns:
        The matched public company profile.

    """
    return await companies.detail(session, slug)


@router.get("/{slug}/logo", response_class=Response, response_model=None)
async def get_company_logo(slug: Annotated[str, Path(max_length=255)], session: auth.Session) -> Response:
    """Serve imported image bytes without exposing external filesystem paths.

    Returns:
        A WebP response with a one-day public cache lifetime and content sniffing disabled.

    """
    # Company logos use one validated image format.
    data = await companies.logo(session, slug)
    return Response(
        content=data,
        media_type="image/webp",
        headers={"Cache-Control": "public, max-age=86400", "X-Content-Type-Options": "nosniff"},
    )
