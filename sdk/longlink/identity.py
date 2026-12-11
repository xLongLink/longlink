import jwt
from uuid import UUID, NAMESPACE_URL, uuid5
from typing import Annotated
from datetime import UTC, datetime, timedelta
from longlink import permissions
from pydantic import BaseModel, ConfigDict, BeforeValidator, ValidationError, field_validator
from longlink.database.users import User

IDENTITY_TOKEN_ALGORITHM = "HS256"
IDENTITY_TOKEN_AUDIENCE = "longlink:identity"
IDENTITY_TOKEN_LIFETIME_SECONDS = 300


class DevelopmentIdentity(BaseModel):
    """Validate a local identity accepted only in development."""

    model_config = ConfigDict(extra="forbid")

    # Local profile and Solution role.
    role: str
    user: Annotated[User, BeforeValidator(User.model_validate)]

    @field_validator("role", mode="before")
    @classmethod
    def validate_role(cls, role: object) -> str:
        """Apply the shared permission role contract to local identities.

        Returns
        -------
        str
            Role name accepted by the permission declaration contract.

        """
        return permissions.validate_roles([role])[0]


def development_users(catalog: permissions.Catalog) -> list[DevelopmentIdentity]:
    """Create stable local personas for the discovered Solution roles.

    Returns
    -------
    list[DevelopmentIdentity]
        One deterministic local user profile per catalog role.

    """
    users: list[DevelopmentIdentity] = []

    # Preserve existing built-in identities while deriving custom ones from their role.
    for role in catalog.roles:
        user_id = (
            UUID(int=2 if role == "read" else 3)
            if role in {"read", "write"}
            else uuid5(NAMESPACE_URL, f"https://longlink.dev/development/users/{role}")
        )
        user = User(
            id=user_id,
            name=f"{role.replace('_', ' ').replace('-', ' ').capitalize()} user",
            email=f"{role}@example.com",
            updated_at=datetime(1970, 1, 1, tzinfo=UTC),
        )
        users.append(DevelopmentIdentity(role=role, user=user))
    return users


def create_identity_token(user: User | None, secret: str, access: permissions.Access) -> str:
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
            "aud": IDENTITY_TOKEN_AUDIENCE,
            "iat": issued_at,
            "exp": issued_at + timedelta(seconds=IDENTITY_TOKEN_LIFETIME_SECONDS),
        },
        secret,
        # Fix the signing algorithm independently of caller-controlled identity data.
        algorithm=IDENTITY_TOKEN_ALGORITHM,
    )


def identity_token_data(token: str, secret: str) -> tuple[User | None, permissions.Access]:
    """Validate the user profile carried by a signed Platform identity assertion.

    Returns
    -------
    tuple[User | None, permissions.Access]
        Verified user with a UTC profile timestamp, or anonymous principal, and endpoint grants.

    Raises
    ------
    jwt.InvalidTokenError
        The secret, signature, claims, grants, profile, or profile timestamp is invalid.

    """
    # Reject missing runtime credentials before attempting JWT verification.
    if not secret:
        msg = "Identity secret is required"
        raise jwt.InvalidTokenError(msg)

    # Restrict verification to LongLink's fixed algorithm and token purpose.
    data = jwt.decode(
        token,
        secret,
        audience=IDENTITY_TOKEN_AUDIENCE,
        algorithms=[IDENTITY_TOKEN_ALGORITHM],
        options={"require": ["exp", "iat", "sub", "access"]},
    )

    # Validate profile fields and require an authoritative timestamp for ordered updates.
    if "profile" not in data:
        msg = "Identity profile is required"
        raise jwt.InvalidTokenError(msg)
    try:
        access = permissions.Access.model_validate(data["access"])
    except ValidationError as exc:
        msg = "Invalid identity token user"
        raise jwt.InvalidTokenError(msg) from exc

    # A signed anonymous principal has no profile and always has explicit endpoint grants.
    if data["sub"] == "anonymous":
        if data["profile"] is not None:
            msg = "Invalid anonymous identity"
            raise jwt.InvalidTokenError(msg)
        return None, access

    profile = data["profile"]
    if not isinstance(profile, dict) or "updated_at" not in profile:
        msg = "Invalid identity token profile"
        raise jwt.InvalidTokenError(msg)

    # The JWT subject is authoritative even if a profile contains an identifier.
    try:
        user = User.model_validate({**profile, "id": data["sub"]})
    # Invalid signed profiles share the JWT authentication error boundary.
    except ValidationError as exc:
        msg = "Invalid identity token user"
        raise jwt.InvalidTokenError(msg) from exc
    if user.updated_at.tzinfo is None:
        msg = "Profile timestamp must include a timezone"
        raise jwt.InvalidTokenError(msg)
    user.updated_at = user.updated_at.astimezone(UTC)
    return user, access
