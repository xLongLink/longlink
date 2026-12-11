import re
import unicodedata
from uuid import UUID, uuid4
from typing import ClassVar, Annotated
from pydantic import Strict, HttpUrl, BaseModel, field_validator, model_validator
from sqlmodel import Field, col
from sqlalchemy import JSON, Enum, Text, Column, LargeBinary
from sqlalchemy.orm import Mapped, column_property, add_mapped_attribute
from longlink.database.platform import PlatformModel
from longlink.database.legalforms import LegalForm


def normalize_website(value: str | None) -> str | None:
    """Normalize nullable company websites before enforcing field length limits.

    Returns
    -------
    str | None
        Canonical HTTP URL, or None when no website was supplied.

    """
    return str(HttpUrl(value)) if value is not None else None


class Company(BaseModel):
    """Validate public company profiles without creating ORM objects."""

    MAX_LOGO_BYTES: ClassVar[int] = 65535
    MAX_SLUG_LENGTH: ClassVar[int] = 255
    MAX_DESCRIPTION_BYTES: ClassVar[int] = 65535
    WEBP_HEADER_BYTES: ClassVar[int] = 12

    # Identity
    id: UUID = Field(default_factory=uuid4, primary_key=True)
    uid: str = Field(max_length=12, index=True)
    ehra: str | None = Field(default=None, max_length=20, unique=True)
    name: str = Field(min_length=1, max_length=255, index=True)
    slug: str = Field(min_length=1, max_length=MAX_SLUG_LENGTH, unique=True)

    # Import ownership
    source: str | None = Field(default=None, max_length=100, index=True)

    # Public profile
    email: str | None = Field(default=None, max_length=320)
    phone: str | None = Field(default=None, max_length=100)
    canton: str | None = Field(default=None, max_length=2)
    sector: str | None = Field(default=None, min_length=1, max_length=100)
    address: str | None = Field(default=None, max_length=2000)
    website: str | None = Field(default=None, max_length=255)
    locations: list[dict[str, str | None]] = Field(default_factory=list, sa_column=Column(JSON, nullable=False))
    legal_form: LegalForm | None = Field(
        default=None,
        sa_column=Column(
            Enum(LegalForm, native_enum=False, values_callable=lambda legal_forms: [form.value for form in legal_forms], length=4),
            nullable=True,
        ),
    )
    description: str | None = Field(default=None, sa_column=Column(Text, nullable=True))

    # Imported image
    logo: Annotated[bytes, Strict()] | None = Field(
        default=None,
        sa_column=Column(LargeBinary, nullable=True),
        repr=False,
    )

    @model_validator(mode="before")
    @classmethod
    def generate_slug(cls, value: object) -> object:
        """Generate omitted slugs from company names and complete EHRA identifiers.

        Returns
        -------
        object
            Profile with a generated slug, or unchanged input when a slug cannot be inferred.

        """
        # Preserve supplied slugs and leave invalid source values to field validation.
        if not isinstance(value, dict) or "slug" in value:
            return value
        name = value.get("name")
        ehra = value.get("ehra")
        if not isinstance(name, str) or not name or not isinstance(ehra, str) or not ehra.isascii() or not ehra.isdecimal():
            return value

        # ASCII slugs avoid collation-dependent differences in unique indexes.
        normalized = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode("ascii")
        stem = re.sub(r"[^a-z0-9]+", "-", normalized.lower()).strip("-") or "company"
        slug = f"{stem[: cls.MAX_SLUG_LENGTH - len(ehra) - 1].rstrip('-')}-{ehra}"
        return {**value, "slug": slug}

    validate_website = field_validator("website", mode="before")(normalize_website)

    @field_validator("legal_form", mode="before")
    @classmethod
    def validate_legal_form(cls, value: object) -> LegalForm | None:
        """Resolve SDK codes and exact official English labels.

        Returns
        -------
        LegalForm | None
            Matching legal form, or None for an explicit null.

        Raises
        ------
        ValueError
            The value is neither a supported code nor an exact official English label.

        """
        if value is None:
            return None
        if isinstance(value, str):
            for form in LegalForm:
                if value in {form.value, form.label}:
                    return form
        msg = f"Unknown legal form {value!r}; use a supported SDK legal-form code"
        raise ValueError(msg)

    @field_validator("description")
    @classmethod
    def validate_description(cls, value: str | None) -> str | None:
        """Keep descriptions within the database TEXT byte capacity.

        Returns
        -------
        str | None
            Unchanged description within the storage limit.

        Raises
        ------
        ValueError
            The UTF-8 description exceeds 65535 bytes.

        """
        if value is not None and len(value.encode("utf-8")) > cls.MAX_DESCRIPTION_BYTES:
            msg = f"description exceeds database byte capacity {cls.MAX_DESCRIPTION_BYTES}"
            raise ValueError(msg)
        return value

    @field_validator("logo")
    @classmethod
    def validate_logo(cls, value: bytes | None) -> bytes | None:
        """Check optional WebP container signatures and byte limits without decoding.

        Returns
        -------
        bytes | None
            Unchanged WebP bytes, or None when no logo was supplied.

        Raises
        ------
        ValueError
            The logo exceeds the byte limit or has an invalid WebP signature or container length.

        """
        if value is None:
            return None
        if len(value) > cls.MAX_LOGO_BYTES:
            msg = f"Logo must contain at most {cls.MAX_LOGO_BYTES} bytes of image data"
            raise ValueError(msg)

        # Match the WebP signature and declared container size, excluding trailing bytes.
        if (
            len(value) < cls.WEBP_HEADER_BYTES
            or value[:4] != b"RIFF"
            or value[8 : cls.WEBP_HEADER_BYTES] != b"WEBP"
            or int.from_bytes(value[4:8], "little") != len(value) - 8
        ):
            msg = "Company logos must use the WebP format"
            raise ValueError(msg)

        return value

    @property
    def logo_url(self) -> str | None:
        """Derive the public image endpoint from validated image bytes."""
        return f"/api/v1/companies/{self.slug}/logo" if self.logo is not None else None

    @property
    def registry_url(self) -> str | None:
        """Derive the canonical registry link from the official identifier."""
        return f"https://www.zefix.admin.ch/en/search/entity/list/firm/{self.ehra}" if self.ehra else None

    @property
    def resolved_legal_form(self) -> str | None:
        """Official English label for a verified legal form."""
        return LegalForm(self.legal_form).label if self.legal_form is not None else None


class CompanyDB(Company, PlatformModel, table=True):
    """Persist public company profiles independently of collection systems."""

    __tablename__: ClassVar[str] = "companies"
    has_logo: ClassVar[Mapped[bool]]

    @property
    def logo_url(self) -> str | None:
        """Derive the public image endpoint without loading image bytes."""
        # New collector objects already hold bytes; deferred profiles use the SQL expression.
        present = self.__dict__["logo"] is not None if "logo" in self.__dict__ else self.has_logo
        return f"/api/v1/companies/{self.slug}/logo" if present else None


# Project image presence without selecting the deferred binary payload.
add_mapped_attribute(CompanyDB, "has_logo", column_property(col(CompanyDB.logo).is_not(None)))
