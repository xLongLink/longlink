import jwt
from uuid import UUID
from datetime import UTC, datetime, timedelta
from pydantic import Field, BaseModel, AwareDatetime
from src.models import permissions
from src.models.types import Email

JWT_ALGORITHM = "HS256"
JWT_AUDIENCE = "longlink:identity"
IDENTITY_TOKEN_LIFETIME_SECONDS = 300


class Profile(BaseModel):
    """Limit signed Solution profiles to public user fields."""

    # Identity
    id: UUID
    name: str = Field(max_length=255)
    email: Email
    avatar: str = Field(max_length=2048)
    updated_at: AwareDatetime


def create_identity_token(user: Profile | None, secret: str, access: permissions.Access) -> str:
    """Create one short-lived Platform identity assertion for a Solution request.

    Returns
    -------
    str
        Signed JWT containing the principal profile and catalog-bound endpoint grants.

    """
    # Bind the assertion to one user and a fixed runtime-only token purpose.
    issued_at = datetime.now(UTC)
    return jwt.encode(
        {
            "sub": str(user.id) if user is not None else "anonymous",
            "profile": user.model_dump(mode="json", exclude={"id"}) if user is not None else None,
            "access": access.model_dump(mode="json"),
            "aud": JWT_AUDIENCE,
            "iat": issued_at,
            "exp": issued_at + timedelta(seconds=IDENTITY_TOKEN_LIFETIME_SECONDS),
        },
        secret,
        # Fix the signing algorithm independently of caller-controlled identity data.
        algorithm=JWT_ALGORITHM,
    )
