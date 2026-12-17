import pytest
from unittest.mock import MagicMock
from src.kubernetes import storageclasses
from tests.conftest import async_items, kubernetes_client


class StorageClass:
    """Expose the metadata consumed from one Kubernetes StorageClass."""

    def __init__(self, name: str, *, default: bool = False) -> None:
        """Build one StorageClass observation."""
        annotations = {storageclasses.DEFAULT_CLASS_ANNOTATION: "true"} if default else {}
        self.metadata = {"name": name, "annotations": annotations}


@pytest.fixture
def storage_class_listing(monkeypatch: pytest.MonkeyPatch, classes: list[StorageClass]) -> None:
    """Supply the selected test case's StorageClasses to the discovery boundary."""
    monkeypatch.setattr(storageclasses.StorageClassResource, "list", MagicMock(return_value=async_items(classes)))


@pytest.mark.parametrize(
    ("classes", "expected"),
    [
        pytest.param([StorageClass("local-path")], "local-path", id="sole-class"),
        # An explicit default wins when several storage classes exist.
        pytest.param([StorageClass("retain"), StorageClass("delete", default=True), StorageClass("other")], "delete", id="default-class"),
    ],
)
# Invalid listings must not silently select an arbitrary storage class.
@pytest.mark.usefixtures("storage_class_listing")
async def test_resolve_selects_unique_storage_class(expected: str) -> None:
    """Select the sole class or the default class from an unambiguous cluster."""
    # Act and assert
    assert await storageclasses.resolve(kubernetes_client()) == expected


@pytest.mark.parametrize(
    ("classes", "message"),
    [
        pytest.param([], "no storage classes", id="none"),
        pytest.param([StorageClass("retain"), StorageClass("delete")], "without a default", id="ambiguous"),
        pytest.param(
            # Multiple defaults are ambiguous even when every class is otherwise valid.
            [StorageClass("retain", default=True), StorageClass("delete", default=True)],
            "multiple default",
            id="multiple-defaults",
        ),
    ],
)
@pytest.mark.usefixtures("storage_class_listing")
async def test_resolve_rejects_ambiguous_storage_classes(message: str) -> None:
    """Reject clusters without a unique StorageClass selection."""
    # Act and assert
    with pytest.raises(ValueError, match=message):
        await storageclasses.resolve(kubernetes_client())
