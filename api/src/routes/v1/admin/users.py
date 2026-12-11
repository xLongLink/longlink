from src import auth
from typing import Annotated
from fastapi import Query, Depends, APIRouter
from collections.abc import Sequence
from src.models.users import AdminUserSummary
from src.database.services import users
from src.models.pagination import Page, Pagination
from src.database.models.users import User

router = APIRouter()


@router.get("/users", response_model=Page[AdminUserSummary])
async def list_users(
    session: auth.Session,
    pagination: Annotated[Pagination, Depends()],
    search: Annotated[str, Query(max_length=200)] = "",
) -> dict[str, Sequence[User] | int]:
    """Return all user summaries for administrator views.

    Returns:
        The requested user page under items and total matching count under total.

    """
    # Search the full administrator listing before pagination.
    items, total = await users.fetch(session, pagination, search.strip())
    return {"items": items, "total": total}
