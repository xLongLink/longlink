import re
from typing import Self, Literal
from pathlib import PurePosixPath
from pydantic import field_validator, model_validator
from longlink.utils import paths
from pydantic_settings import BaseSettings, SettingsConfigDict

DATABASE_SCHEMA_PATTERN = re.compile(r"^(?:[A-Za-z_][A-Za-z0-9_]*|[0-9a-f]{32})$")


class Envs(BaseSettings):
    """SDK environment model loaded from process variables only (no `.env` file)."""

    model_config = SettingsConfigDict(env_prefix="LONGLINK_")

    # Runtime
    ENV: Literal["development", "testing", "production"] = "development"
    IDENTITY_SECRET: str | None = None

    # Database
    DATABASE_HOST: str | None = None
    DATABASE_NAME: str | None = None
    DATABASE_PORT: int | None = None
    DATABASE_SCHEMA: str | None = None
    DATABASE_PASSWORD: str | None = None
    DATABASE_USERNAME: str | None = None
    DATABASE_CERTIFICATE: str | None = None

    # Storage
    STORAGE_BUCKET: str | None = None
    STORAGE_PREFIX: str | None = None
    STORAGE_REGION: str | None = None
    STORAGE_PASSWORD: str | None = None
    STORAGE_USERNAME: str | None = None
    STORAGE_ENDPOINT_URL: str | None = None
    STORAGE_CERTIFICATE: str | None = None

    @field_validator("STORAGE_BUCKET")
    @classmethod
    def validate_storage_bucket(cls, value: str | None) -> str | None:
        """Normalize one storage bucket without accepting nested paths.

        Returns
        -------
        str | None
            Normalized bucket name, or the unchanged empty value.

        Raises
        ------
        ValueError
            The bucket contains traversal, unsafe separators, or more than one path component.

        """
        if not value:
            return value
        try:
            bucket = paths.relative_path(value)
        except ValueError as exc:
            msg = "Storage buckets must be bucket names"
            raise ValueError(msg) from exc
        if len(PurePosixPath(bucket).parts) != 1:
            msg = "Storage buckets must be bucket names"
            raise ValueError(msg)
        return bucket

    @field_validator("STORAGE_PREFIX")
    @classmethod
    def validate_storage_prefix(cls, value: str | None) -> str | None:
        """Normalize a relative storage prefix without allowing scope traversal.

        Returns
        -------
        str | None
            Normalized prefix, or the unchanged empty value.

        Raises
        ------
        ValueError
            The prefix is absolute, empty after normalization, or contains unsafe traversal or separators.

        """
        if not value:
            return value
        try:
            return paths.relative_path(value)
        except ValueError as exc:
            msg = "Storage prefixes must be relative paths inside a bucket"
            raise ValueError(msg) from exc

    @model_validator(mode="after")
    def validate_production_settings(self) -> Self:
        """Require the complete Platform runtime contract in production.

        Returns
        -------
        Self
            Settings unchanged after environment-specific validation.

        Raises
        ------
        ValueError
            Production settings are missing or the database schema is not a valid PostgreSQL identifier.

        """
        # Local environments supply their own SQLite and filesystem defaults.
        if self.ENV != "production":
            return self

        missing_settings = [
            name
            for name in (
                "DATABASE_HOST",
                "DATABASE_NAME",
                "DATABASE_PORT",
                "DATABASE_SCHEMA",
                "DATABASE_CERTIFICATE",
                "DATABASE_PASSWORD",
                "DATABASE_USERNAME",
                "STORAGE_BUCKET",
                "STORAGE_PREFIX",
                "STORAGE_REGION",
                "STORAGE_PASSWORD",
                "STORAGE_USERNAME",
                "STORAGE_ENDPOINT_URL",
                "IDENTITY_SECRET",
            )
            if (value := getattr(self, name)) is None or (isinstance(value, str) and not value.strip())
        ]

        # Report every missing production setting in one validation error.
        if missing_settings:
            msg = f"Production settings are required: {', '.join(missing_settings)}"
            raise ValueError(msg)

        # PostgreSQL identifiers cannot be safely bound as query parameters.
        if not DATABASE_SCHEMA_PATTERN.fullmatch(self.DATABASE_SCHEMA or ""):
            msg = "DATABASE_SCHEMA must be a valid PostgreSQL identifier"
            raise ValueError(msg)

        return self

    @model_validator(mode="after")
    def validate_storage_scope(self) -> Self:
        """Require a bucket whenever a storage prefix is configured.

        Returns
        -------
        Self
            Settings with a self-contained storage scope.

        Raises
        ------
        ValueError
            A prefix is configured without a bucket.

        """
        if self.STORAGE_PREFIX and not self.STORAGE_BUCKET:
            msg = "Storage prefixes require a bucket"
            raise ValueError(msg)
        return self
