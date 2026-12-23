from src import auth
from uuid import UUID
from typing import Annotated
from fastapi import Depends, APIRouter
from src.models import permissions as models
from src.database.services import permissions
from src.database.models.solutions import Solution

router = APIRouter(prefix="/solutions/{solution_id}")


async def _managed_solution(session: auth.Session, solution_id: UUID, user: auth.CurrentUser) -> Solution:
    """Authorize permission management.

    Returns:
        The locked Solution for this request.

    """
    return await permissions.load_solution(session, solution_id, user.id)


ManagedSolution = Annotated[Solution, Depends(_managed_solution)]


@router.get("/permissions", response_model=models.PermissionSettings)
async def settings(session: auth.Session, solution: ManagedSolution) -> dict[str, list[str] | UUID | None]:
    """Inspect repository-defined defaults before configuring Solution access.

    Returns:
        Deployed role names and revision_id, with an empty role list when no catalog is deployed.

    """
    definition = await permissions.catalog(session, solution)
    return {"roles": definition.roles if definition is not None else [], "revision_id": solution.deployed_revision_id}


@router.get("/members/{member_id}/access", response_model=models.MemberAccess)
async def member_access(session: auth.Session, solution: ManagedSolution, member_id: UUID) -> dict[str, object]:
    """Return one active member's saved Solution role.

    Returns:
        The member's saved runtime role and reviewed revision UUID.

    """
    return await permissions.member(session, solution, member_id)


@router.put("/members/{member_id}/access", status_code=204, response_model=None)
async def update_access(
    session: auth.Session,
    solution: ManagedSolution,
    member_id: UUID,
    payload: models.AccessUpdate,
) -> None:
    """Assign an SDK-defined role or remove one member's Solution access with null."""
    await permissions.update_member(session, solution, member_id, payload)
    await session.commit()
