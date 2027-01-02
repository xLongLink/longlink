from uuid import UUID, uuid4
from typing import ClassVar
from datetime import UTC
from sqlmodel import Field
from sqlalchemy import JSON, Column
from src.identity import Profile
from src.database.models.base import AuditTable


class User(AuditTable, table=True):
    """Represent a local LongLink user account."""

    __tablename__: ClassVar[str] = "users"

    # Identifier
    id: UUID = Field(default_factory=uuid4, primary_key=True)

    # Metadata
    name: str = Field(default="", max_length=255)
    email: str = Field(unique=True, index=True, max_length=254)
    avatar: str = Field(default="", max_length=2048)

    # Appearance
    theme: str = Field(default="system", max_length=6)
    preferences: dict[str, object] = Field(default_factory=dict, sa_column=Column(JSON, nullable=False))

    # Authentication
    password: str = Field(max_length=128)
    google_id: str | None = Field(default=None, unique=True, index=True, max_length=255)
    github_id: str | None = Field(default=None, unique=True, index=True, max_length=255)

    # State
    administrator: bool = Field(default=False)

    def runtime_profile(self) -> Profile:
        """Build the signed runtime profile.

        Returns:
            The public user profile with a UTC update timestamp.

        """
        return Profile(id=self.id, name=self.name, email=self.email, avatar=self.avatar, updated_at=self.updated_at.replace(tzinfo=UTC))
