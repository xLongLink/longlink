from src import auth
from typing import Annotated
from fastapi import Query, Depends, APIRouter
from collections.abc import Sequence
from src.models.resources import OrganizationIdentity
from src.database.services import organizations
from src.models.pagination import Page, Pagination
from src.database.models.organizations import Organization

router = APIRouter()


@router.get("/organizations", response_model=Page[OrganizationIdentity])
async def list_organizations(
    session: auth.Session,
    pagination: Annotated[Pagination, Depends()],
    search: Annotated[str, Query(max_length=200)] = "",
) -> dict[str, Sequence[Organization] | int]:
    """Return all organizations for administrator views.

    Returns:
        The requested Organization page under items and total matching count under total.

    """
    # Search the full administrator listing before pagination.
    items, total = await organizations.fetch(session, pagination, search.strip())
    return {"items": items, "total": total}
