import pytest
from http import HTTPStatus
from uuid import uuid4
from httpx2 import AsyncClient
from datetime import timedelta
from factories import fail_operation, claim_operation, queue_operation, create_organization
from src.database.session import session_scope
from src.database.models.users import User
from src.database.models.operations import Operation


async def test_operations_endpoint_rejects_anonymous_requests(client: AsyncClient) -> None:
    """Require authentication before exposing reconciliation history."""
    # Act
    response = await client.get("/api/v1/operations")

    # Assert
    assert response.status_code == HTTPStatus.UNAUTHORIZED
    assert response.json() == {"detail": "Not authenticated"}


async def test_operations_endpoint_rejects_non_administrators(clients: tuple[AsyncClient, AsyncClient, AsyncClient]) -> None:
    """Require Platform administrator access for reconciliation history."""
    # Act
    response = await clients[1].get("/api/v1/operations")

    # Assert
    assert response.status_code == HTTPStatus.FORBIDDEN
    assert response.json() == {"detail": "Permission required"}


async def test_operations_endpoint_paginates_history(clients: tuple[AsyncClient, AsyncClient, AsyncClient]) -> None:
    """Return each reconciliation operation once across paginated history."""
    # Arrange
    older_operation = await queue_operation(target_id=uuid4())
    newer_operation = await queue_operation(target_id=uuid4())
    expected_ids = [str(newer_operation.id), str(older_operation.id)]

    # Make the expected descending order independent of factory execution timing.
    async with session_scope() as session:
        operation = await session.get(Operation, older_operation.id)
        assert operation is not None
        operation.created_at = newer_operation.created_at - timedelta(seconds=1)
        await session.commit()

    # Act
    first_page = await clients[0].get("/api/v1/operations?page=1&page_size=1")
    second_page = await clients[0].get("/api/v1/operations?page=2&page_size=1")

    # Assert
    assert first_page.status_code == HTTPStatus.OK
    assert second_page.status_code == HTTPStatus.OK
    first_payload = first_page.json()
    second_payload = second_page.json()
    assert first_payload["total"] == len(expected_ids)
    assert second_payload["total"] == len(expected_ids)
    assert [item["id"] for item in first_payload["items"]] == expected_ids[:1]
    assert [item["id"] for item in second_payload["items"]] == expected_ids[1:]
    assert all(item["failed"] is None for item in [*first_payload["items"], *second_payload["items"]])
    assert all(item["resource_name"] is None for item in [*first_payload["items"], *second_payload["items"]])


async def test_operations_endpoint_serializes_failed_organization_operation(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """Expose terminal failure details and the resolved organization name to administrators."""
    # Arrange
    organization = await create_organization(users[1])
    await queue_operation(target_id=organization.id)
    operation = await claim_operation()
    assert operation is not None
    failed = await fail_operation(operation, "Compute provisioning failed")
    assert failed is True

    # Act
    response = await clients[0].get("/api/v1/operations")

    # Assert
    assert response.status_code == HTTPStatus.OK
    item = next(item for item in response.json()["items"] if item["id"] == str(operation.id))
    assert item["target_id"] == str(organization.id)
    assert item["resource_name"] == organization.name
    assert item["status"] == "failed"
    assert item["failed"] == "Compute provisioning failed"
    assert item["finished_at"] is not None


@pytest.mark.parametrize(
    "query",
    [
        # Reject invalid pagination before querying operation history.
        pytest.param("page=0", id="page-below-minimum"),
        pytest.param("page_size=0", id="page-size-below-minimum"),
        pytest.param("page_size=101", id="page-size-above-maximum"),
    ],
)
async def test_operations_endpoint_rejects_out_of_bounds_pagination(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    query: str,
) -> None:
    """Reject offset-based page requests outside the published bounds."""
    # Act
    response = await clients[0].get(f"/api/v1/operations?{query}")

    # Assert
    assert response.status_code == HTTPStatus.UNPROCESSABLE_ENTITY
    assert response.json() == {"detail": "Invalid request. Please check your input and try again."}
