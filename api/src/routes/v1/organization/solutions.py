from src import auth
from fastapi import Response, APIRouter
from src.operations import registries
from src.models.solutions import SolutionCreate
from src.database.services import solutions

router = APIRouter()


@router.post("/solutions", status_code=204)
async def create_solution(
    session: auth.Session,
    payload: SolutionCreate,
    membership: auth.OrganizationMaintainer,
    response: Response,
) -> None:
    """Create Solution state and queue its explicit deployment lifecycle."""
    # Release the authorization transaction before registry I/O.
    await session.commit()

    # Resolve immutable image metadata before creating durable Solution state.
    inspected = await registries.inspect(membership.organization_id, payload.image)
    solution = await solutions.create(session, membership.organization_id, payload, inspected, user_id=membership.user_id)
    response.headers["X-Solution-Id"] = str(solution.id)
    await session.commit()
