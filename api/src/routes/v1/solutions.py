from src import auth
from uuid import UUID
from fastapi import APIRouter, HTTPException
from src.utils import images
from src.kubernetes import client
from src.kubernetes import solutions as solution_resources
from src.models.types import Image
from src.models.metadata import LongLinkMetadata
from src.models.solutions import SolutionPatch, SolutionVisibility, SolutionUpdateCheck
from src.database.services import solutions, registries
from sqlalchemy.ext.asyncio import AsyncSession
from src.database.models.solutions import Revision, Solution

router = APIRouter(prefix="/solutions/{solution_id}")


async def _inspect_update(session: AsyncSession, solution: Solution) -> tuple[Revision, LongLinkMetadata]:
    """Inspect the repository's latest image for the authorized desired revision.

    Returns:
        The desired revision snapshot and the repository's latest immutable image metadata.

    Raises:
        HTTPException: With status 409 if the Solution has no desired revision.

    """
    # Reuse authorized Solution access without holding command locks across registry calls.
    revision = (
        await session.get(Revision, solution.desired_revision_id, populate_existing=True)
        if solution.desired_revision_id is not None
        else None
    )
    if revision is None:
        raise HTTPException(status_code=409, detail="Solution has no desired revision")

    # Follow latest for updates, including Solutions created with a version tag or digest.
    source = Image(revision.image)
    source = Image(f"{source.registry}/{source.repository}:latest")
    connection = await registries.resolve(session, solution.organization_id, revision.registry_connection_id, source)
    await session.commit()
    metadata = await images.required_metadata(source, connection)

    return revision, metadata


@router.patch("/visibility", response_model=SolutionVisibility)
async def update_visibility(solution_id: UUID, payload: SolutionVisibility, session: auth.Session, user: auth.CurrentUser) -> Solution:
    """Publish or unpublish a Solution with current maintenance authority.

    Returns:
        The Solution with its updated publication flag.

    """
    # Serialize visibility changes with membership revocation and Solution lifecycle commands.
    solution = await solutions.access(session, solution_id, user.id)
    solution.public = payload.public
    solution.updated_id = user.id
    await session.commit()
    return solution


@router.get("/update", response_model=SolutionUpdateCheck)
async def check_update(session: auth.Session, user: auth.CurrentUser, solution: auth.SolutionMaintainer) -> dict[str, object]:
    """Inspect the repository's latest image without changing deployment state.

    Returns:
        Current release identity, inspected image metadata, revision_id, and configured environment names.

    Raises:
        HTTPException: With status 409 if the desired revision changes during inspection.

    """
    # Revalidate maintenance access and the source after unlocked inspection.
    revision, metadata = await _inspect_update(session, solution)
    solution = await solutions.access(session, solution.id, user.id, mode="inspect")
    if solution.desired_revision_id != revision.id:
        raise HTTPException(status_code=409, detail="Desired revision changed during inspection. Check again.")

    # Expose the reviewed revision and configured names, never environment values.
    return {
        "current_image": revision.image,
        "current_version": revision.version,
        "metadata": metadata,
        "revision_id": revision.id,
        "configured_envs": sorted(revision.envs),
    }


@router.post("/update", status_code=204)
async def apply_update(session: auth.Session, user: auth.CurrentUser, solution: auth.SolutionMaintainer, payload: SolutionPatch) -> None:
    """Re-resolve latest and deploy a changed immutable image or configuration.

    Raises:
        HTTPException: With status 409 if the desired revision changed since review or during inspection.

    """
    if payload.expected_revision_id is not None and payload.expected_revision_id != solution.desired_revision_id:
        raise HTTPException(status_code=409, detail="Desired revision changed since review. Check again.")

    # Inspect without command locks, then revalidate the desired state and maintenance access.
    revision, metadata = await _inspect_update(session, solution)

    # Lock registry state before the Solution and fence concurrent deployment commands.
    if revision.registry_connection_id is not None:
        await registries.lock(session, solution.organization_id)
    solution = await solutions.access(session, solution.id, user.id)
    if solution.desired_revision_id != revision.id:
        raise HTTPException(status_code=409, detail="Desired revision changed during inspection. Check again.")
    if payload.expected_image is not None and payload.expected_image != metadata.image:
        raise HTTPException(status_code=409, detail="Latest image changed since review. Check again.")

    # Apply explicit environment edits while preserving untouched secrets.
    environment = dict(revision.envs)
    for name, value in payload.envs.items():
        if value is None:
            environment.pop(name, None)
        else:
            environment[name] = value

    # Admit the reviewed deployment and queue it in the final transaction.
    await solutions.deploy(session, solution, user.id, (metadata, revision.registry_connection_id), environment)
    await session.commit()


@router.get("/logs")
async def get_solution_logs(solution_id: UUID, access: auth.SolutionLogAccess) -> list[str]:
    """Return recent pod logs for one managed solution.

    Returns:
        Recent Solution or migration log lines.

    Raises:
        HTTPException: With status 503 if cluster access or log retrieval fails.

    """
    # Reuse the authorized cluster connection without loading Solution secrets.
    organization_id, kubeconfig = access

    # Map expected cluster log failures to a service-unavailable response.
    try:
        cluster = await client.api(kubeconfig)
        return await solution_resources.logs(cluster, organization_id, solution_id)

    # Do not expose cluster diagnostics through the public log endpoint.
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail="Solution logs unavailable") from exc


@router.delete("", status_code=204)
async def delete_solution(solution_id: UUID, session: auth.Session, user: auth.CurrentUser) -> None:
    """Mark one Solution absent and queue explicit lifecycle cleanup."""
    await solutions.delete(session, solution_id, user.id)

    await session.commit()
