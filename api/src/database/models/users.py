from uuid import UUID, uuid4
from typing import ClassVar
from datetime import UTC
from sqlmodel import Field
from longlink.database import users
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

    # Authentication
    password: str = Field(max_length=128)
    google_id: str | None = Field(default=None, unique=True, index=True, max_length=255)
    github_id: str | None = Field(default=None, unique=True, index=True, max_length=255)

    # State
    administrator: bool = Field(default=False)

    def runtime_profile(self) -> users.User:
        """Build the signed runtime profile.

        Returns:
            The SDK user with a UTC update timestamp.

        """
        return users.User.model_validate(self, update={"updated_at": self.updated_at.replace(tzinfo=UTC)})
