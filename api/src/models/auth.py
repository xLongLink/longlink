from typing import Annotated
from pydantic import Field, BaseModel
from src.models.types import Email

Password = Annotated[str, Field(min_length=1, max_length=1024)]


class OAuthCallback(BaseModel):
    """Validate the provider's sign-in callback query."""

    code: str | None = Field(default=None, max_length=4096)
    state: str | None = Field(default=None, max_length=512)
    error: str | None = Field(default=None, max_length=128)


class TokenPayload(BaseModel):
    """Validate one unchanged authentication token."""

    # Authentication
    token: str = Field(min_length=1, max_length=4096)


class EmailPayload(BaseModel):
    """Return one verified email address."""

    # Identity
    email: Email


class OAuthAvailability(BaseModel):
    """Return the external sign-in providers enabled for this Platform."""

    # Providers
    github: bool
    google: bool


class PasswordLogin(BaseModel):
    """Validate one local password login request."""

    # Identity
    email: Email = Field(max_length=254)

    # Authentication
    password: Password


class RegistrationComplete(BaseModel):
    """Validate profile and password setup after email authentication."""

    # Profile
    name: str = Field(min_length=1, max_length=255)

    # Authentication
    password: Password


class PasswordResetComplete(BaseModel):
    """Validate a new password supplied with browser-only reset proof."""

    # Authentication
    password: Password
