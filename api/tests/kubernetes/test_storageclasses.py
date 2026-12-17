import pytest
from unittest.mock import AsyncMock
from src.kubernetes import storageclasses
from kubernetes.aio.dynamic import DynamicClient


def storage_class(name: str, *, default: bool = False) -> dict:
    """Build a StorageClass listing entry.

    Returns:
        The metadata exposed by the Kubernetes API.

    """
    annotations = {storageclasses.DEFAULT_CLASS_ANNOTATION: "true"} if default else {}
    return {"metadata": {"name": name, "annotations": annotations}}


@pytest.mark.parametrize(
    ("classes", "expected"),
    [
        pytest.param([storage_class("local-path")], "local-path", id="sole-class"),
        # An explicit default wins when several storage classes exist.
        pytest.param(
            [storage_class("retain"), storage_class("delete", default=True), storage_class("other")],
            "delete",
            id="default-class",
        ),
    ],
)
async def test_resolve_selects_unique_storage_class(classes: list[dict], expected: str) -> None:
    """Select the sole class or the default class from an unambiguous cluster."""
    # Arrange
    api = AsyncMock(spec=DynamicClient)
    api.get.return_value = {"items": classes}

    # Act and assert
    assert await storageclasses.resolve(api) == expected


@pytest.mark.parametrize(
    ("classes", "message"),
    [
        pytest.param([], "no storage classes", id="none"),
        pytest.param([storage_class("retain"), storage_class("delete")], "without a default", id="ambiguous"),
        pytest.param(
            # Multiple defaults are ambiguous even when every class is otherwise valid.
            [storage_class("retain", default=True), storage_class("delete", default=True)],
            "multiple default",
            id="multiple-defaults",
        ),
    ],
)
async def test_resolve_rejects_ambiguous_storage_classes(classes: list[dict], message: str) -> None:
    """Reject clusters without a unique StorageClass selection."""
    # Arrange
    api = AsyncMock(spec=DynamicClient)
    api.get.return_value = {"items": classes}

    # Act and assert
    with pytest.raises(ValueError, match=message):
        await storageclasses.resolve(api)
