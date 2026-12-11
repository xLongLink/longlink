import pytest
from kr8s import NotFoundError
from typing import TYPE_CHECKING, cast
from src.kubernetes.utils import apply

if TYPE_CHECKING:
    from kr8s.asyncio.objects import APIObject


@pytest.mark.parametrize(
    ("exists", "expected_calls"),
    [
        pytest.param(False, [("patch", {"metadata": {"name": "dashboard"}}), ("create", None)], id="missing"),
        pytest.param(True, [("patch", {"metadata": {"name": "dashboard"}})], id="existing"),
    ],
)
async def test_apply_creates_missing_resources_and_repairs_existing_ones(
    *,
    exists: bool,
    expected_calls: list[tuple[str, object | None]],
) -> None:
    """Create absent resources and patch existing resources with their desired manifest."""
    # Arrange
    calls: list[tuple[str, object | None]] = []

    class Resource:
        """Record Kubernetes resource mutation requests."""

        def __init__(self) -> None:
            """Initialize the desired resource manifest."""
            self.raw = {"metadata": {"name": "dashboard"}}

        @staticmethod
        async def create() -> None:
            """Record resource creation."""
            calls.append(("create", None))

        @staticmethod
        async def patch(manifest: object) -> None:
            """Record a drift-repair manifest.

            Raises:
                NotFoundError: If the configured resource disappears during drift repair.

            """
            calls.append(("patch", manifest))
            if not exists:
                msg = "Resource missing"
                raise NotFoundError(msg)

    # Act
    await apply(cast("APIObject", Resource()))

    # Assert
    assert calls == expected_calls
