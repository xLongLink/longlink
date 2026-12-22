import pytest
from pydantic import BaseModel, ValidationError
from src.models.types import Image, ValidatedImage


@pytest.mark.parametrize(
    ("reference", "message"),
    [
        pytest.param("", "required", id="empty"),
        pytest.param("g" * 256, "too long", id="too-long"),
        pytest.param("https://ghcr.io/longlink/dashboard:latest", "must not be a URL", id="url"),
        pytest.param("ghcr.io/longlink/dashboard:la test", "invalid characters", id="whitespace"),
        # References require an explicit registry and release selector.
        pytest.param("dashboard:latest", "registry host is required", id="missing-registry"),
        pytest.param("longlink/dashboard", "tag or digest is required", id="missing-tag"),
        pytest.param("ghcr.io/longlink/dashboard@sha256", "digest is invalid", id="invalid-digest"),
        pytest.param("user@ghcr.io/longlink/dashboard:latest", "registry is invalid", id="registry-credentials"),
        pytest.param("ghcr.io:invalid/longlink/dashboard:latest", "registry port is invalid", id="invalid-registry-port"),
        pytest.param("ghcr.io/LongLink/dashboard:latest", "repository is invalid", id="invalid-repository"),
        pytest.param("ghcr.io/longlink/dashboard:", "tag is invalid", id="invalid-tag"),
    ],
)
def test_image_rejects_invalid_references(reference: str, message: str) -> None:
    """Reject image references that are ambiguous or not OCI-shaped."""
    # The API requires explicit, plain image references.
    with pytest.raises(ValueError, match=message):
        Image(reference)


def test_image_validates_and_serializes_as_a_pydantic_string() -> None:
    """Expose Image fields as normalized, validated strings in Pydantic models."""

    # Arrange
    class ImageModel(BaseModel):
        """Provide one Pydantic boundary for an image reference."""

        image: ValidatedImage

    # Act
    model = ImageModel.model_validate({"image": " ghcr.io/longlink/dashboard:latest "})

    # Assert
    assert isinstance(model.image, Image)
    assert model.image.registry == "ghcr.io"
    assert model.image.repository == "longlink/dashboard"
    assert model.image.tag_or_digest == "latest"
    assert model.model_dump(mode="json") == {"image": "ghcr.io/longlink/dashboard:latest"}
    assert ImageModel.model_json_schema()["properties"]["image"]["type"] == "string"
    with pytest.raises(ValidationError, match="Image registry host is required"):
        ImageModel.model_validate({"image": "dashboard:latest"})
