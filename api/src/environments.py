from typing import Self, Literal
from pydantic import Field, HttpUrl, field_validator, model_validator
from src.models.types import Email
from pydantic_settings import BaseSettings, SettingsConfigDict


class Env(BaseSettings):
    """Define startup-validated settings for one LongLink Platform API replica."""

    # Optional Organization payments
    STRIPE_SECRET_KEY: str | None = Field(default=None, min_length=1)
    STRIPE_WEBHOOK_SECRET: str | None = Field(default=None, min_length=1)

    # Authentication
    PUBLIC_URL: str = Field(default="http://localhost:5173", pattern=r"^https?://")
    DEV_SERVER: bool = False
    SESSION_KEY: str = Field(min_length=32)
    GITHUB_OAUTH_CLIENT_ID: str | None = Field(default=None, min_length=1)
    GOOGLE_OAUTH_CLIENT_ID: str | None = Field(default=None, min_length=1)
    GITHUB_OAUTH_CLIENT_SECRET: str | None = Field(default=None, min_length=1)
    GOOGLE_OAUTH_CLIENT_SECRET: str | None = Field(default=None, min_length=1)

    # Initial Platform administrator
    ADMIN_EMAIL: Email
    ADMIN_PASSWORD: str = Field(min_length=1)

    # Authentication email delivery
    SMTP_FROM: Email = "no-reply@longlink.dev"
    SMTP_HOST: str
    SMTP_PORT: int = Field(default=587, ge=1, le=65535)
    SMTP_TRANSPORT: Literal["plain", "starttls", "tls"] = "starttls"
    SMTP_PASSWORD: str | None = None
    SMTP_USERNAME: str | None = None

    # Encryption for infrastructure credentials persisted by the Platform
    ENCRYPTION_KEY: str = Field(min_length=32)

    # Control plane database URL
    DATABASE_URL: str

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", env_parse_none_str="null", extra="ignore")

    @property
    def api_url(self) -> str:
        """Use the local API listener when Bun serves the frontend separately."""
        if self.DEV_SERVER and self.PUBLIC_URL == "http://localhost:5173":
            return "http://localhost:8000"
        return self.PUBLIC_URL

    @property
    def stripe_enabled(self) -> bool:
        """Enable Stripe only when both credentials are configured."""
        return bool(self.STRIPE_SECRET_KEY and self.STRIPE_WEBHOOK_SECRET)

    @field_validator("PUBLIC_URL")
    @classmethod
    def validate_public_url(cls, value: str) -> str:
        """Normalize the public browser origin and require safe transport.

        Returns:
            The normalized origin without a trailing slash.

        Raises:
            ValueError: If the URL is not a secure origin or loopback HTTP origin.

        """
        # Only loopback browser origins may use plaintext HTTP, independently of deployment mode.
        public = HttpUrl(value)
        if public.scheme != "https" and public.host not in {"localhost", "127.0.0.1", "[::1]"}:
            msg = "PUBLIC_URL must use HTTPS except on loopback"
            raise ValueError(msg)
        if public.username is not None or public.password is not None or public.path not in {None, "/"} or public.query or public.fragment:
            msg = "PUBLIC_URL must be an origin without credentials, path, query, or fragment"
            raise ValueError(msg)
        return str(public).rstrip("/")

    @model_validator(mode="after")
    def validate_stripe(self) -> Self:
        """Require a complete pair of correctly prefixed Stripe credentials.

        Returns:
            These settings after validating optional payment credentials.

        Raises:
            ValueError: If Stripe credentials are incomplete or have invalid prefixes.

        """
        # Paid deployments require a complete Stripe configuration; unconfigured installations remain free.
        if self.STRIPE_SECRET_KEY or self.STRIPE_WEBHOOK_SECRET:
            if self.STRIPE_SECRET_KEY is None or self.STRIPE_WEBHOOK_SECRET is None:
                msg = "Stripe requires STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET"
                raise ValueError(msg)
            if not self.STRIPE_SECRET_KEY.startswith(("sk_test_", "sk_live_", "rk_test_", "rk_live_")):
                msg = "STRIPE_SECRET_KEY must be a Stripe secret or restricted key"
                raise ValueError(msg)

            # Webhooks use a separate signing secret, not the API key.
            if not self.STRIPE_WEBHOOK_SECRET.startswith("whsec_"):
                msg = "STRIPE_WEBHOOK_SECRET must be a Stripe signing secret"
                raise ValueError(msg)
        return self

    @model_validator(mode="after")
    def validate_smtp(self) -> Self:
        """Require an SMTP host and complete optional authentication credentials.

        Returns:
            These settings after validating email delivery configuration.

        Raises:
            ValueError: If the SMTP host is blank or authentication credentials are incomplete.

        """
        # All authentication workflows use a real SMTP server, including local mail capture.
        if not self.SMTP_HOST.strip():
            msg = "SMTP_HOST is required"
            raise ValueError(msg)

        # Authenticated SMTP requires a complete credential pair and a delivery host.
        if (self.SMTP_USERNAME is None) != (self.SMTP_PASSWORD is None):
            msg = "SMTP_USERNAME and SMTP_PASSWORD must be configured together"
            raise ValueError(msg)
        return self

    @model_validator(mode="after")
    def validate_oauth(self) -> Self:
        """Require complete credentials for each configured OAuth provider.

        Returns:
            These settings after validating provider credential pairs.

        Raises:
            ValueError: If either OAuth provider has incomplete credentials.

        """
        # OAuth providers require both confidential client credentials before their routes are enabled.
        if (self.GOOGLE_OAUTH_CLIENT_ID is None) != (self.GOOGLE_OAUTH_CLIENT_SECRET is None):
            msg = "GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET must be configured together"
            raise ValueError(msg)
        if (self.GITHUB_OAUTH_CLIENT_ID is None) != (self.GITHUB_OAUTH_CLIENT_SECRET is None):
            msg = "GITHUB_OAUTH_CLIENT_ID and GITHUB_OAUTH_CLIENT_SECRET must be configured together"
            raise ValueError(msg)

        return self


env = Env()  # pyright: ignore[reportCallIssue]
