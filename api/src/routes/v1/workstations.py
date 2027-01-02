import time
import hashlib
import secrets
from src import auth
from uuid import UUID
from typing import Literal, Annotated
from fastapi import Body, Header, APIRouter, HTTPException
from pydantic import Field, BaseModel, SecretStr, StringConstraints
from sqlmodel import col, select
from sqlalchemy import func, delete, update
from src.database.models.users import User
from src.database.models.workstations import Workstation, TunnelStatus

router = APIRouter(prefix="/workstations")
pairing_seconds = 300
online_seconds = 60


class WorkstationCreate(BaseModel):
    """Name chosen by the workstation owner."""

    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=255)]


class Pairing(BaseModel):
    """Local pairing request."""

    code: SecretStr
    name: str = Field(min_length=1, max_length=255)


class Registration(BaseModel):
    """Device credential and account for local confirmation."""

    email: str
    token: str


class Project(BaseModel):
    """Project metadata visible to the owner."""

    name: str = Field(min_length=1, max_length=255)
    origin: str = Field(max_length=300, pattern=r"^https://[a-z0-9-]+(\.[a-z0-9-]+)+$")


class Route(Project):
    """Live project endpoint with a temporary admission ticket."""

    ticket: str = Field(pattern=r"^[a-f0-9]{64}$")


class Device(BaseModel):
    """Saved workstation and its last reported projects."""

    id: UUID
    name: str
    online: bool
    status: TunnelStatus | Literal["offline"]
    projects: list[Project]


def digest(value: str) -> str:
    """Return a lookup key for a random credential.

    Returns:
        SHA-256 digest.

    """
    return hashlib.sha256(value.encode()).hexdigest()


@router.post("/code")
async def issue(session: auth.Session, user: auth.CurrentUser, workstation: WorkstationCreate | None = None) -> str:
    """Issue a single-use pairing code to the signed-in owner.

    Returns:
        Random code valid for five minutes.

    """
    now = int(time.time())
    await session.execute(delete(Workstation).where(col(Workstation.name).is_(None), col(Workstation.seen) <= now - pairing_seconds))
    code = secrets.token_urlsafe(24)
    session.add(Workstation(user_id=user.id, credential=digest(code), seen=now, pending_name=workstation.name if workstation else None))
    await session.commit()
    return code


@router.post("/pair")
async def pair(session: auth.Session, pairing: Pairing) -> Registration:
    """Consume the code atomically and identify the account for local confirmation.

    Returns:
        The new device credential.

    Raises:
        HTTPException: If the code is invalid or expired.

    """
    token = secrets.token_urlsafe(32)
    credential = digest(pairing.code.get_secret_value())
    await session.execute(
        update(Workstation)
        .where(
            col(Workstation.name).is_(None),
            col(Workstation.credential) == credential,
            col(Workstation.seen) > int(time.time()) - pairing_seconds,
        )
        .values(name=func.coalesce(col(Workstation.pending_name), pairing.name), pending_name=None, credential=digest(token), seen=0),
    )
    result = await session.scalars(select(User.email).join(Workstation).where(Workstation.credential == digest(token)))
    email = result.one_or_none()
    if not email:
        raise HTTPException(401, "Invalid or expired code.")
    await session.commit()
    return Registration(email=email, token=token)


@router.delete("", status_code=204)
async def disconnect(session: auth.Session, authorization: Annotated[str, Header()]) -> None:
    """Let a local device discard its registration."""
    if authorization.startswith("Bearer "):
        await session.execute(
            delete(Workstation).where(col(Workstation.name).is_not(None), col(Workstation.credential) == digest(authorization[7:])),
        )
        await session.commit()


@router.put("/heartbeat", status_code=204)
async def heartbeat(
    session: auth.Session,
    authorization: Annotated[str, Header()],
    projects: Annotated[list[Route], Body(max_length=100)],
    status: TunnelStatus = "online",
) -> None:
    """Refresh routes and short-lived admission tickets for this device.

    Raises:
        HTTPException: If the device credential is invalid.

    """
    if not authorization.startswith("Bearer "):
        raise HTTPException(401)
    result = await session.scalars(
        select(Workstation)
        .where(
            col(Workstation.name).is_not(None),
            col(Workstation.credential) == digest(authorization[7:]),
        )
        .with_for_update(),
    )
    row = result.one_or_none()
    if not row:
        raise HTTPException(401)
    row.seen = int(time.time())
    row.status = status
    if status == "online":
        row.projects = [project.model_dump() for project in projects]
    await session.commit()


@router.get("")
async def devices(session: auth.Session, user: auth.CurrentUser) -> list[Device]:
    """List saved projects even while the workstation is offline.

    Returns:
        Workstations for the current account.

    """
    result = await session.scalars(select(Workstation).where(Workstation.user_id == user.id, col(Workstation.name).is_not(None)))
    cutoff = time.time() - online_seconds
    return [
        Device(
            id=row.id,
            name=row.name,
            online=row.seen > cutoff and row.status == "online",
            status=row.status if row.seen > cutoff else "offline",
            projects=[Project.model_validate(p) for p in row.projects],
        )
        for row in result
        if row.name
    ]


@router.post("/{device}/access")
async def access(session: auth.Session, user: auth.CurrentUser, device: UUID, project: Project) -> str:
    """Authorize one project on an online workstation.

    Returns:
        A temporary project ticket.

    Raises:
        HTTPException: If the project is unavailable.

    """
    row = await session.get(Workstation, device)
    if row and row.user_id == user.id and row.status == "online" and row.seen > time.time() - online_seconds:
        for route in row.projects:
            if route["origin"] == project.origin and route["name"] == project.name:
                return route["ticket"]
    raise HTTPException(404, "Project unavailable.")


@router.delete("/{device}", status_code=204)
async def revoke(session: auth.Session, user: auth.CurrentUser, device: UUID) -> None:
    """Invalidate a device and remove its routes."""
    await session.execute(delete(Workstation).where(col(Workstation.id) == device, col(Workstation.user_id) == user.id))
    await session.commit()
