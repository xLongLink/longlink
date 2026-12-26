import hashlib
from uuid import UUID
from typing import Literal, Annotated, get_args
from pydantic import Field, BaseModel, ConfigDict, StringConstraints, field_validator, model_validator

Method = Literal["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]

METHODS = frozenset(get_args(Method))
READ_ONLY_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})
MAX_CATALOG_BYTES = 262144
Role = Annotated[str, StringConstraints(strict=True, pattern=r"^[a-z][a-z0-9_-]{0,63}$")]


class Endpoint(BaseModel):
    """Describe one registered business operation."""

    model_config = ConfigDict(extra="forbid")

    # Operation identity and default access.
    path: str = Field(max_length=512, pattern=r"^/")
    roles: list[Role] = Field(max_length=64)
    method: Method

    @field_validator("roles")
    @classmethod
    def validate_roles(cls, roles: list[str]) -> list[str]:
        """Reject repeated role declarations.

        Returns:
            Roles in the order used to sign the catalog.

        Raises:
            ValueError: If a role occurs more than once.

        """
        if len(roles) != len(set(roles)):
            msg = "Endpoint roles must be unique"
            raise ValueError(msg)
        return roles

    @property
    def key(self) -> str:
        """Derive the unique operation identity from its registered route."""
        return f"{self.method} {self.path}"


class Catalog(BaseModel):
    """Describe the complete, deterministic Solution permission definition."""

    model_config = ConfigDict(extra="forbid")

    # Image metadata contract.
    endpoints: list[Endpoint] = Field(max_length=512)

    @model_validator(mode="after")
    def validate_catalog(self) -> "Catalog":
        """Require unique sorted identities and bounded image metadata.

        Returns
        -------
        Catalog
            Catalog with validated ordering, uniqueness, and serialized size.

        Raises
        ------
        ValueError
            Endpoint keys are duplicated or unsorted, or serialized metadata exceeds 262144 bytes.

        """
        keys = [endpoint.key for endpoint in self.endpoints]
        if keys != sorted(set(keys)) or len(self.model_dump_json().encode()) > MAX_CATALOG_BYTES:
            msg = "Permission catalog must be bounded, unique, and sorted"
            raise ValueError(msg)
        return self

    @property
    def digest(self) -> str:
        """Identify exact defaults and endpoint-index ordering in runtime assertions."""
        return hashlib.sha256(self.model_dump_json().encode()).hexdigest()

    @property
    def roles(self) -> list[str]:
        """Expose built-in roles and role names discovered from endpoint declarations."""
        return sorted({"read", "write"} | {role for endpoint in self.endpoints for role in endpoint.roles})

    def access(self, role: str) -> "Access":
        """Resolve catalog-bound endpoint grants for a Solution role.

        Returns
        -------
        Access
            Catalog digest and indices of endpoints granted to the role.

        """
        # Bind endpoint indices to the exact catalog used to resolve the role.
        indices = [index for index, endpoint in enumerate(self.endpoints) if role in endpoint.roles]
        return Access(catalog=self.digest, endpoints=indices)


class Access(BaseModel):
    """Carry bounded, Platform-signed endpoint grants for one runtime."""

    model_config = ConfigDict(extra="forbid")

    # Catalog-bound endpoint grants.
    catalog: str = Field(pattern=r"^[a-f0-9]{64}$")
    endpoints: list[int] = Field(max_length=512)


class PermissionSettings(BaseModel):
    """Expose discovered defaults without Solution secrets."""

    # Deployed catalog.
    roles: list[str]
    revision_id: UUID | None


class AccessUpdate(BaseModel):
    """Assign an SDK-defined role or disable Solution access with null."""

    model_config = ConfigDict(extra="forbid")

    # Assignment and reviewed release.
    role: str | None = Field(min_length=1, max_length=64)
    revision_id: UUID


class MemberAccess(BaseModel):
    """Return the saved role and its deployed revision."""

    # Saved configuration.
    role: str | None
    revision_id: UUID
