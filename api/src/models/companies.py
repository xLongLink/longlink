from uuid import UUID
from pydantic import Field, HttpUrl, BaseModel, ConfigDict, AliasChoices, field_validator
from src.models.pagination import Page


class CompanyLocation(BaseModel):
    """Public contact information for one company location."""

    # Public fields
    kind: str = Field(max_length=100)
    email: str | None = Field(default=None, max_length=320)
    phone: str | None = Field(default=None, max_length=100)
    address: str | None = Field(default=None, max_length=2000)
    map_url: str | None = Field(default=None, max_length=2083)
    source_url: str | None = Field(default=None, max_length=2048)

    @field_validator("map_url", "source_url")
    @classmethod
    def validate_url(cls, value: str | None) -> str | None:
        """Allow only HTTP links in public location maps and sources."""

        return str(HttpUrl(value)) if value else None


class CompanySummary(BaseModel):
    """Public company directory entry."""

    model_config = ConfigDict(from_attributes=True)

    # Public fields
    id: UUID
    uid: str = Field(pattern=r"^CHE\d{9}$")
    ehra: str | None = Field(default=None, pattern=r"^[0-9]+$", max_length=20)
    logo: str | None = Field(default=None, validation_alias=AliasChoices("logo_url", "logo"))
    name: str = Field(min_length=1, max_length=255)
    slug: str = Field(min_length=1, max_length=255)
    canton: str | None = Field(default=None, max_length=2)
    sector: str | None = Field(default=None, min_length=1, max_length=100)
    website: str | None = Field(default=None, max_length=255)
    description: str | None = Field(default=None, max_length=20000)

    @field_validator("website", mode="before")
    @classmethod
    def validate_url(cls, value: str | None) -> str | None:
        """Allow only HTTP company websites."""

        return str(HttpUrl(value)) if value is not None else None


class CompanyProfile(CompanySummary):
    """Public company profile without collection evidence."""

    # Public fields
    email: str | None = Field(default=None, max_length=320)
    phone: str | None = Field(default=None, max_length=100)
    address: str | None = Field(default=None, max_length=2000)
    locations: list[CompanyLocation] = Field(default_factory=list)
    legal_form: str | None = Field(default=None, max_length=255, validation_alias=AliasChoices("resolved_legal_form", "legal_form"))
    registry_url: str | None = Field(default=None, max_length=255)

    @field_validator("registry_url")
    @classmethod
    def validate_registry_url(cls, value: str | None) -> str | None:
        """Allow only HTTP registry links."""

        return str(HttpUrl(value)) if value else None


class CompanyPage(Page[CompanySummary]):
    """Company results with the effective pagination bounds."""

    # Pagination
    page: int
    page_size: int
