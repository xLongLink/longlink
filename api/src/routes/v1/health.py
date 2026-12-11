from fastapi import APIRouter
from sqlalchemy import text
from src.database.session import session_scope

router = APIRouter()


@router.get("/healthz", response_model=dict[str, bool])
async def healthz() -> dict[str, bool]:
    """Return a simple liveness response.

    Returns:
        An alive flag set to True without querying infrastructure.

    """
    return {"alive": True}


@router.head("/readyz", include_in_schema=False)
@router.get("/readyz", response_model=dict[str, bool])
async def readyz() -> dict[str, bool]:
    """Return readiness after verifying Platform database connectivity.

    Returns:
        A ready flag set to True after the database probe succeeds.

    """
    # Require a live database connection before routing requests to this replica.
    async with session_scope() as session:
        await session.execute(text("SELECT 1"))

    return {"ready": True}
