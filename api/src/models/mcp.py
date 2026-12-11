from uuid import UUID
from typing import Literal
from datetime import datetime
from pydantic import Field, HttpUrl, BaseModel, field_validator, model_validator

MAX_REDIRECT_URI_LENGTH = 2048
ASCII_CONTROL_CHARACTER_LIMIT = 32


class ClientMetadata(BaseModel):
    """Describe public clients with fixed safe callbacks."""

    # Client metadata
    client_name: str = Field(default="MCP client", min_length=1, max_length=128)
    redirect_uris: list[str] = Field(min_length=1, max_length=10)
    response_types: list[Literal["code"]] = Field(default=["code"], min_length=1, max_length=1)
    token_endpoint_auth_method: Literal["none"] = Field(default="none")

    @field_validator("redirect_uris")
    @classmethod
    def validate_redirects(cls, values: list[str]) -> list[str]:
        """Reject ambiguous or unsafe callbacks without fetching client-controlled URLs.

        Returns:
            The supplied callback URLs after validation.

        Raises:
            ValueError: If callbacks are duplicated or contain an unsafe or ambiguous redirect URL.

        """
        # Permit HTTPS and local HTTP clients, but never credentials, fragments, or control characters.
        for value in values:
            parsed = HttpUrl(value)
            if parsed.scheme != "https" and (parsed.scheme != "http" or parsed.host not in {"localhost", "127.0.0.1", "[::1]"}):
                msg = "Callbacks must use HTTPS (or loopback HTTP) without credentials or fragments"
                raise ValueError(msg)
            if (
                len(value) > MAX_REDIRECT_URI_LENGTH
                or any(character.isspace() or ord(character) < ASCII_CONTROL_CHARACTER_LIMIT for character in value)
                or "\\" in value
                or any(part is not None for part in (parsed.username, parsed.password, parsed.fragment))
            ):
                msg = "Callbacks must use HTTPS (or loopback HTTP) without credentials or fragments"
                raise ValueError(msg)
        return values


class ClientRegistration(ClientMetadata):
    """Negotiate public authorization-code clients with fixed safe callbacks."""

    # Requested client grants
    grant_types: list[Literal["authorization_code", "refresh_token"]] = Field(default=["authorization_code"], min_length=1, max_length=2)

    @field_validator("grant_types")
    @classmethod
    def negotiate_grants(cls, values: list[Literal["authorization_code", "refresh_token"]]) -> list[Literal["authorization_code"]]:
        """Return only the implemented grant even when a client also requests refresh tokens.

        Returns:
            A list containing only the authorization-code grant.

        Raises:
            ValueError: If the client does not request the authorization-code grant.

        """
        # RFC 7591 permits replacing requested metadata with the server's supported values.
        if "authorization_code" not in values:
            msg = "The authorization_code grant is required"
            raise ValueError(msg)
        return ["authorization_code"]


class RegisteredClient(ClientMetadata):
    """Return public registration metadata, never a confidential client credential."""

    # Accepted client grants
    grant_types: list[Literal["authorization_code"]] = Field(default=["authorization_code"], min_length=1, max_length=1)

    # Assigned client identity
    client_id: UUID


class AuthorizationRequest(BaseModel):
    """Validate authorization parameters before any external redirect is allowed."""

    # Requested access
    state: str = Field(min_length=1, max_length=1024)
    scope: Literal["mcp"] = "mcp"
    resource: str = Field(max_length=2048)
    client_id: UUID
    redirect_uri: str = Field(max_length=MAX_REDIRECT_URI_LENGTH)
    response_type: Literal["code"]
    code_challenge: str = Field(pattern=r"^[A-Za-z0-9_-]{43}$")
    code_challenge_method: Literal["S256"]


class Approval(AuthorizationRequest):
    """Bind explicit browser approval to the validated authorization request."""

    # Consent decision
    approve: bool
    solution_ids: list[UUID] = Field(default_factory=list, max_length=100)
    organization_id: UUID | None = None


class SolutionChoice(BaseModel):
    """Describe a currently accessible Solution without runtime secrets."""

    # Selection
    id: UUID
    name: str
    organization_id: UUID
    organization_name: str


class GrantUpdate(BaseModel):
    """Narrow an existing grant without silently expanding consent."""

    # Granted access
    solution_ids: list[UUID] = Field(min_length=1, max_length=100)


class Consent(BaseModel):
    """Describe the actual client callback and available Solution choices."""

    # Approval context
    expires_in: int
    client_name: str
    redirect_uri: str
    solutions: list[SolutionChoice]


class AuthorizationRedirect(BaseModel):
    """Return a validated client redirect after a browser consent decision."""

    # Navigation
    url: str


class TokenExchange(BaseModel):
    """Validate the form fields binding one authorization-code exchange."""

    # Authorization proof
    code: str = Field(max_length=128)
    resource: str = Field(max_length=2048)
    client_id: UUID
    grant_type: str = Field(max_length=64)
    redirect_uri: str = Field(max_length=MAX_REDIRECT_URI_LENGTH)
    code_verifier: str = Field(pattern=r"^[A-Za-z0-9._~-]{43,128}$")

    @model_validator(mode="before")
    @classmethod
    def omit_empty_fields(cls, value: object) -> object:
        """Preserve individual Form fields' treatment of empty values as missing.

        Returns:
            The mapping without empty string fields, or the unchanged non-mapping input.

        """
        # Model-backed forms otherwise accept empty strings that individual required forms reject.
        if isinstance(value, dict):
            return {name: field for name, field in value.items() if not isinstance(field, str) or field}
        return value


class AccessToken(BaseModel):
    """Return a short-lived opaque MCP access credential."""

    # Token response
    scope: Literal["mcp"] = "mcp"
    token_type: Literal["Bearer"] = Field(default="Bearer")
    expires_in: int
    access_token: str


class OAuthFailure(BaseModel):
    """Describe OAuth errors without returning submitted credentials."""

    # Protocol error
    error: str
    error_description: str


class TokenSummary(BaseModel):
    """Expose revocation handles without access credentials or hashes."""

    # Granted access
    id: UUID
    client_id: UUID
    client_name: str
    expires_at: datetime
    solution_ids: list[UUID]
    organization_id: UUID


class ResourceMetadata(BaseModel):
    """Publish RFC 9728 resource discovery for the platform connector."""

    # Resource metadata
    resource: str
    scopes_supported: list[str]
    authorization_servers: list[str]
    bearer_methods_supported: list[str] = ["header"]


class ServerMetadata(BaseModel):
    """Publish the supported public-client OAuth authorization flow."""

    # Authorization server metadata
    issuer: str
    token_endpoint: str
    scopes_supported: list[str]
    revocation_endpoint: str
    grant_types_supported: list[str]
    registration_endpoint: str
    authorization_endpoint: str
    response_types_supported: list[str]
    code_challenge_methods_supported: list[str]
    token_endpoint_auth_methods_supported: list[str]
