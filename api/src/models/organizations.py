from enum import StrEnum
from uuid import UUID
from datetime import datetime
from pydantic import Field, BaseModel, ConfigDict, model_validator
from src.models import pricing
from src.models.roles import OrganizationRoles
from src.models.types import Email
from src.models.users import UserIdentity
from src.models.statuses import Status

MAX_SOLUTIONS = 100
FREE_MAX_SOLUTIONS = 10
MAX_SOLUTION_CPU_MILLICORES = 500
MAX_STRIPE_AMOUNT = 99_999_999


def solution_limit(*, has_payment_method: bool) -> int:
    """Determine the Organization's Solution allowance.

    Returns:
        The paid or free Solution limit.

    """
    return MAX_SOLUTIONS if has_payment_method else FREE_MAX_SOLUTIONS


def solution_cpu_millicores(compute_cpu_millicores: int) -> int:
    """Cap a Solution's CPU limit at the Organization's available compute.

    Returns:
        The per-Solution CPU limit in millicores.

    """
    return min(MAX_SOLUTION_CPU_MILLICORES, compute_cpu_millicores)


class DatabaseState(StrEnum):
    """Describe the availability of an Organization's CNPG database."""

    available = "available"
    failed = "failed"
    sleeping = "sleeping"
    waking = "waking"


class OrganizationCreate(BaseModel):
    """Validate organization creation payloads."""

    # Metadata
    name: str = Field(min_length=1, max_length=128)


class OrganizationUsage(BaseModel):
    """Describe current Organization usage, limits, and month-end pricing."""

    # Monthly prices
    cpu_monthly_price: int = int(pricing.CPU_MONTHLY_PRICE)
    ram_gib_monthly_price: int = int(pricing.RAM_GIB_MONTHLY_PRICE)
    storage_gib_monthly_price: int = int(pricing.STORAGE_GIB_MONTHLY_PRICE)

    # Usage and payments
    status: Status
    solutions: int = Field(ge=0)
    max_solutions: int
    stripe_enabled: bool
    has_payment_method: bool
    database_state: DatabaseState

    # Independent resource pools
    storage_bytes: int
    compute_ram_bytes: int
    database_ram_bytes: int
    compute_cpu_millicores: int
    database_storage_bytes: int
    database_cpu_millicores: int


class OrganizationUsageUpdate(BaseModel):
    """Validate independently purchased resource pools."""

    model_config = ConfigDict(extra="forbid")

    # Independent resource pools
    storage_bytes: int = Field(strict=True, gt=0, le=2**53 - 1)
    compute_ram_bytes: int = Field(strict=True, ge=256 * 1024**2, le=2**53 - 1)
    database_ram_bytes: int = Field(strict=True, ge=256 * 1024**2, le=2**53 - 1)
    compute_cpu_millicores: int = Field(strict=True, ge=250, multiple_of=250, le=2**31 - 1)
    database_storage_bytes: int = Field(strict=True, ge=pricing.FREE_DATABASE_BYTES, le=2**53 - 1)
    database_cpu_millicores: int = Field(strict=True, ge=250, multiple_of=250, le=2**31 - 1)

    @model_validator(mode="after")
    def validate_price(self) -> "OrganizationUsageUpdate":
        """Keep summed pool prices within the payment provider limit.

        Returns:
            This allocation update after checking the total monthly price.

        Raises:
            ValueError: If the allocation price exceeds the payment provider's amount limit.

        """
        # Reject capacity that cannot be charged as a Stripe CHF invoice.
        monthly_price = sum(
            pricing.allocation_amounts(
                self.compute_cpu_millicores + self.database_cpu_millicores,
                self.compute_ram_bytes + self.database_ram_bytes,
                self.storage_bytes + self.database_storage_bytes,
            ),
        )
        if monthly_price > MAX_STRIPE_AMOUNT:
            msg = "Monthly capacity price exceeds the payment provider limit"
            raise ValueError(msg)
        return self


class OrganizationByteUsage(BaseModel):
    """Report measured resource bytes against an Organization's configured capacity."""

    # Measurement
    space_used: int = Field(ge=0)

    # Capacity
    quota_bytes: int = Field(ge=0)


class OrganizationInvitationCreate(BaseModel):
    """Validate organization invitation payloads."""

    # Metadata
    email: Email

    # State
    role: OrganizationRoles


class OrganizationMemberUpdate(BaseModel):
    """Validate organization member update payloads."""

    # State
    role: OrganizationRoles


class OrganizationInvitationResponse(BaseModel):
    """Represent one organization invitation in API responses."""

    model_config = ConfigDict(from_attributes=True)

    # Identifier
    id: UUID

    # Metadata
    email: str

    # State
    role: OrganizationRoles

    # Audit
    created_at: datetime


class OrganizationMemberAccessResponse(BaseModel):
    """Represent one Organization member and their access role."""

    model_config = ConfigDict(from_attributes=True)

    # Relationships
    user: UserIdentity

    # Access
    role: OrganizationRoles
