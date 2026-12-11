import re
import urllib.parse
from typing import Self
from longlink import images
from pydantic import GetCoreSchemaHandler
from pydantic_core import CoreSchema, core_schema

# Match disjoint algorithm and digest segments without backtracking on untrusted values.
IMAGE_DIGEST_PATTERN = re.compile(r"[A-Za-z][A-Za-z0-9]*+(?:[+._-][A-Za-z][A-Za-z0-9]*+)*+:[A-Za-z0-9=_+.-]++")
MAX_IMAGE_REFERENCE_LENGTH = 255
ASCII_CONTROL_CHARACTER_LIMIT = 32
ASCII_DELETE_CHARACTER = 127


def _selector(remainder: str) -> tuple[str, str]:
    """Validate and split an image repository and its tag or digest.

    Returns:
        The repository and validated tag or digest.

    Raises:
        ValueError: If the tag or digest is missing or invalid.

    """
    if "@" in remainder:
        repository, _, tag_or_digest = remainder.partition("@")
        if not IMAGE_DIGEST_PATTERN.fullmatch(tag_or_digest):
            msg = "Image digest is invalid"
            raise ValueError(msg)
    else:
        repository, separator, tag_or_digest = remainder.rpartition(":")
        if not separator:
            msg = "Image reference tag or digest is required"
            raise ValueError(msg)
        if not images.DOCKER_TAG_PATTERN.fullmatch(tag_or_digest):
            msg = "Image tag is invalid"
            raise ValueError(msg)
    return repository, tag_or_digest


def _validate_registry(registry: str) -> None:
    """Reject malformed registry hosts, credentials, and ports.

    Raises:
        ValueError: If the registry authority is invalid.

    """
    parsed_registry = urllib.parse.urlsplit(f"//{registry}")
    if parsed_registry.hostname is None or parsed_registry.username or parsed_registry.password:
        msg = "Image registry is invalid"
        raise ValueError(msg)
    try:
        _ = parsed_registry.port
    except ValueError as exc:
        msg = "Image registry port is invalid"
        raise ValueError(msg) from exc


class Image(str):
    """Represent one validated fully-qualified OCI image reference."""

    __slots__ = ("registry", "repository", "tag_or_digest")

    registry: str
    repository: str
    tag_or_digest: str

    def __new__(cls, image: str) -> Self:
        """Parse and validate one fully-qualified OCI image reference.

        Raises:
            ValueError: If the reference has an invalid registry, repository, tag, digest, or URL structure.

        """
        # Preserve already-validated values across API and service boundaries.
        if isinstance(image, cls):
            return image

        value = image.strip()

        # Require one bounded plain reference rather than a URL.
        if not value:
            msg = "Image reference is required"
            raise ValueError(msg)
        if len(value) > MAX_IMAGE_REFERENCE_LENGTH:
            msg = "Image reference is too long"
            raise ValueError(msg)
        if value.startswith("//") or "://" in value:
            msg = "Image reference must not be a URL"
            raise ValueError(msg)

        # Reject invisible separators before parsing registry and repository boundaries.
        if any(
            character.isspace() or ord(character) < ASCII_CONTROL_CHARACTER_LIMIT or ord(character) == ASCII_DELETE_CHARACTER
            for character in value
        ):
            msg = "Image reference contains invalid characters"
            raise ValueError(msg)

        registry, separator, remainder = value.partition("/")

        # Require an explicit registry host.
        if not separator:
            msg = "Image registry host is required"
            raise ValueError(msg)

        repository, tag_or_digest = _selector(remainder)
        _validate_registry(registry)

        # Require valid repository path components.
        if any(not images.DOCKER_NAME_COMPONENT_PATTERN.fullmatch(component) for component in repository.split("/")):
            msg = "Image repository is invalid"
            raise ValueError(msg)

        reference = str.__new__(cls, value)
        reference.registry = registry
        reference.repository = repository
        reference.tag_or_digest = tag_or_digest
        return reference

    @classmethod
    def __get_pydantic_core_schema__(cls, _source_type: object, _handler: GetCoreSchemaHandler) -> CoreSchema:
        """Expose the image as a validated string in Pydantic and OpenAPI schemas.

        Returns:
            A string schema validated by the Image constructor and serialized as text.

        """
        return core_schema.no_info_after_validator_function(cls, core_schema.str_schema(), serialization=core_schema.to_string_ser_schema())
