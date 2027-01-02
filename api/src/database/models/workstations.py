from uuid import UUID, uuid4
from typing import Literal, ClassVar
from sqlmodel import Field
from sqlalchemy import JSON, Column, String
from src.database.models.base import PlatformModel

TunnelStatus = Literal["connecting", "provisioning", "online"]


class Workstation(PlatformModel, table=True):
    """A pending pairing or registered device owned by one account."""

    __tablename__: ClassVar[str] = "workstations"

    id: UUID = Field(default_factory=uuid4, primary_key=True)
    user_id: UUID = Field(foreign_key="users.id", index=True)
    credential: str = Field(unique=True, max_length=64)
    name: str | None = Field(default=None, max_length=255)
    pending_name: str | None = Field(default=None, max_length=255)
    seen: int
    status: TunnelStatus = Field(default="online", sa_column=Column(String(12), nullable=False))
    projects: list[dict[str, str]] = Field(default_factory=list, sa_column=Column(JSON, nullable=False))
