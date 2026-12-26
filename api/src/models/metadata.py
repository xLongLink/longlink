from uuid import UUID
from typing import Annotated
from pydantic import Field, HttpUrl, BaseModel, AfterValidator
from src.models.types import ValidatedImage
from src.models.permissions import Catalog


def validate_banner(value: str) -> str:
    """Require a hosted HTTPS URL without embedded credentials.

    Returns
    -------
    str
        Original banner URL after validation.

    Raises
    ------
    ValueError
        The URL lacks an HTTPS host, contains credentials, whitespace, or control characters.

    """
    url = HttpUrl(value)
    if url.scheme != "https" or url.username is not None or url.password is not None:
        msg = "Banner must be an HTTPS URL without credentials"
        raise ValueError(msg)
    if any(character.isspace() or not character.isprintable() for character in value):
        msg = "Banner URL must not contain whitespace or control characters"
        raise ValueError(msg)
    return value


Banner = Annotated[str, Field(max_length=2048), AfterValidator(validate_banner)]


class EnvironmentMetadata(BaseModel):
    """Typed metadata for a single environment variable."""

    # Runtime metadata.
    name: str
    required: bool
    description: str | None = None


class LongLinkMetadata(BaseModel):
    """Structured metadata extracted from OCI and LongLink image labels."""

    # Runtime
    image: ValidatedImage

    # Metadata
    banner: Banner | None = None
    version: str | None = None
    description: str | None = None

    # Relationships
    permissions: Catalog | None = None
    environments: list[EnvironmentMetadata] = Field(default_factory=list)


type InspectedImage = tuple[LongLinkMetadata, UUID | None]
