from src import auth
from fastapi import APIRouter
from src.operations import registries
from src.models.solutions import SolutionCreate
from src.database.services import solutions

router = APIRouter()


@router.post("/organizations/{organization_id}/solutions", status_code=204)
async def create_solution(session: auth.Session, payload: SolutionCreate, membership: auth.OrganizationMaintainer) -> None:
    """Create Solution state and queue its explicit deployment lifecycle."""

    # Release the authorization transaction before registry I/O.
    await session.commit()

    # Resolve immutable image metadata before creating durable Solution state.
    metadata, connection_id = await registries.inspect(membership.organization_id, payload.image)

    await solutions.create(
        session,
        membership.organization_id,
        metadata=metadata,
        name=payload.name,
        description=payload.description,
        envs=payload.envs,
        user_id=membership.user_id,
        # Retain the credential that successfully resolved this image.
        registry_connection_id=connection_id,
    )
    await session.commit()
