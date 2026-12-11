import re
from uuid import UUID
from typing import Annotated
from datetime import datetime
from pydantic import Field, BaseModel, AfterValidator, field_validator
from src.models.types import Image
from src.models.metadata import LongLinkMetadata
from src.models.statuses import Status
from src.models.resources import OrganizationIdentity, OrganizationSolutionSummary

MAX_ENVIRONMENT_VARIABLES = 100
MAX_ENVIRONMENT_NAME_LENGTH = 253
MAX_ENVIRONMENT_VALUE_LENGTH = 32768
MAX_ENVIRONMENT_BYTES = 512 * 1024


def validate_environment_variables(envs: dict[str, str]) -> dict[str, str]:
    """Validate solution environment names, ownership, and bounded value sizes.

    Returns:
        The supplied environment mapping after validation.

    Raises:
        ValueError: If names are invalid or reserved, values have invalid types,
            or variable count or encoded sizes exceed the configured limits.

    """
    # Limit the number of environment values accepted per solution.
    if len(envs) > MAX_ENVIRONMENT_VARIABLES:
        msg = "Solution environment contains too many variables"
        raise ValueError(msg)

    # Validate each environment name and value independently.
    for name, value in envs.items():
        if len(name) > MAX_ENVIRONMENT_NAME_LENGTH:
            msg = f"Environment variable '{name}' is too long"
            raise ValueError(msg)

        # Environment names must be shell-compatible identifiers.
        if not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", name):
            msg = f"Environment variable '{name}' is invalid"
            raise ValueError(msg)

        # Reserve Platform-managed runtime variables for reconciliation.
        if name.startswith("LONGLINK_"):
            msg = f"Environment variable '{name}' is reserved for the LongLink Platform"
            raise ValueError(msg)

        # Bound environment values to avoid oversized runtime secrets.
        if len(value) > MAX_ENVIRONMENT_VALUE_LENGTH:
            msg = f"Environment variable '{name}' value is too long"
            raise ValueError(msg)

    # Leave room for base64 expansion and Kubernetes Secret metadata.
    if sum(len(name.encode("utf-8")) + len(value.encode("utf-8")) for name, value in envs.items()) > MAX_ENVIRONMENT_BYTES:
        msg = "Solution environment is too large"
        raise ValueError(msg)

    return envs


class SolutionCreate(BaseModel):
    """Validate solution creation metadata and release configuration."""

    # Release configuration
    envs: Annotated[dict[str, str], AfterValidator(validate_environment_variables)] = Field(default_factory=dict)
    name: str = Field(min_length=1, max_length=100)
    image: Image
    description: str | None = Field(default=None, max_length=255)


class SolutionPatch(BaseModel):
    """Preserve omitted values and remove variables explicitly set to null."""

    envs: dict[str, str | None] = Field(default_factory=dict)
    expected_revision_id: UUID | None = None

    @field_validator("envs")
    @classmethod
    def validate_patch(cls, envs: dict[str, str | None]) -> dict[str, str | None]:
        """Validate names and supplied values, including removal names.

        Returns:
            The validated patch preserving None values that request removal.

        """
        validate_environment_variables({name: value or "" for name, value in envs.items()})
        return envs


class SolutionUpdateCheck(BaseModel):
    """Expose a candidate and configured names, never environment values."""

    # Current release
    revision_id: UUID
    current_image: str = Field(description="Immutable image of the desired revision used for this update check.")
    current_version: str | None = Field(default=None, description="OCI version label of the desired image, when available.")
    configured_envs: list[str]

    # Candidate
    metadata: LongLinkMetadata


class SolutionResponse(OrganizationSolutionSummary):
    """Represent one solution in API responses."""

    # Relationships
    organization: OrganizationIdentity

    # Metadata
    description: str | None = Field(...)

    # Desired release
    image_desired: str
    deployed_revision_id: UUID | None

    # Audit
    created_at: datetime


class SolutionVisibility(BaseModel):
    """Validate a maintainer's publication decision."""

    # Visibility
    public: bool


class PublicOrganization(BaseModel):
    """Expose only a public Solution's owning Organization identity."""

    model_config = {"from_attributes": True}

    # Identity
    id: UUID
    name: str


class PublicSolution(BaseModel):
    """Expose public display metadata without deployment configuration or credentials."""

    model_config = {"from_attributes": True}

    # Identity
    id: UUID
    name: str
    description: str | None

    # State
    status: Status
    public: bool
    banner: str | None = None
    deployed_version: str | None

    # Organization
    organization: PublicOrganization
