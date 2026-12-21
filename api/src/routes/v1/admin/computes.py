from src import auth
from uuid import UUID
from typing import Annotated
from fastapi import Query, Depends, APIRouter, HTTPException
from sqlalchemy.exc import IntegrityError
from src.operations import computes
from collections.abc import Sequence
from src.models.computes import ComputeRegistryCreate, ComputeRegistryResponse
from src.database.services import compute
from src.models.pagination import Page, Pagination
from src.database.models.computes import ComputeRegistry

router = APIRouter()


@router.post("/computes", response_model=ComputeRegistryResponse, status_code=201)
async def create_compute_registry(session: auth.Session, payload: ComputeRegistryCreate) -> ComputeRegistry:
    """Register a compute target after verifying its infrastructure inline.

    Returns:
        The newly persisted and verified compute registry.

    Raises:
        HTTPException: With status 409 if the compute registry already exists.

    """
    # Discover and verify infrastructure without writing an unverified registration.
    candidate = await computes.prepare(payload)

    # Persist the verified connection as immediately assignable.
    session.add(candidate)

    # Translate duplicate names or physical clusters to one stable API conflict.
    try:
        await session.commit()
    except IntegrityError as exc:
        raise HTTPException(status_code=409, detail="Compute registry already exists") from exc
    return candidate


@router.get("/computes", response_model=Page[ComputeRegistryResponse])
async def list_compute_registries(
    session: auth.Session,
    pagination: Annotated[Pagination, Depends()],
    search: Annotated[str, Query(max_length=200)] = "",
) -> dict[str, Sequence[ComputeRegistry] | int]:
    """Return all registered compute backends.

    Returns:
        The requested registry page under items and total matching count under total.

    """
    # Search the full administrator listing before pagination.
    items, total = await compute.fetch(session, pagination, search.strip())
    return {"items": items, "total": total}


@router.delete("/computes/{registry_id}", status_code=204)
async def delete_compute_registry(session: auth.Session, registry_id: UUID) -> None:
    """Remove one unused compute registration without changing its cluster."""
    # Remove only a registered Compute with no Organization dependency.
    await compute.delete(session, registry_id)
    await session.commit()
