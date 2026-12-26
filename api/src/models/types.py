import re
import urllib.parse
from typing import Annotated
from pydantic import EmailStr, ValidateAs, WrapValidator, AfterValidator, PlainSerializer, ValidatorFunctionWrapHandler
from dataclasses import dataclass

Email = Annotated[EmailStr, AfterValidator(str.lower)]

DOCKER_NAME_COMPONENT_PATTERN = re.compile(r"^[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*$")
DOCKER_TAG_PATTERN = re.compile(r"^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$")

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
        if not DOCKER_TAG_PATTERN.fullmatch(tag_or_digest):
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


@dataclass(frozen=True, slots=True, init=False)
class Image:
    """Represent one validated fully-qualified OCI image reference."""

    value: str
    registry: str
    repository: str
    tag_or_digest: str

    def __init__(self, image: str) -> None:
        """Parse and validate one fully-qualified OCI image reference.

        Raises:
            ValueError: If the reference has an invalid registry, repository, tag, digest, or URL structure.

        """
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
        if any(not DOCKER_NAME_COMPONENT_PATTERN.fullmatch(component) for component in repository.split("/")):
            msg = "Image repository is invalid"
            raise ValueError(msg)

        object.__setattr__(self, "value", value)
        object.__setattr__(self, "registry", registry)
        object.__setattr__(self, "repository", repository)
        object.__setattr__(self, "tag_or_digest", tag_or_digest)


def _validate_image(value: object, handler: ValidatorFunctionWrapHandler) -> Image:
    """Reuse immutable image references across model boundaries.

    Returns:
        The existing reference or a newly validated image.

    """
    return value if isinstance(value, Image) else handler(value)


ValidatedImage = Annotated[
    Image,
    ValidateAs(str, Image),
    WrapValidator(_validate_image),
    PlainSerializer(lambda image: image.value, return_type=str),
]
