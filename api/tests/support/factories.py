import pytest
import secrets
from uuid import UUID, uuid4
from sqlmodel import col
from sqlalchemy import select
from collections.abc import Sequence
from src.models.roles import OrganizationRoles
from src.models.types import Image
from src.models.metadata import LongLinkMetadata
from src.database.session import session_scope
from src.models.solutions import SolutionCreate
from src.database.services import solutions, operations
from src.models.operations import OperationKind
from src.models.permissions import Catalog
from src.database.models.users import User
from src.database.models.computes import ComputeRegistry
from src.database.models.solutions import Solution
from src.database.models.operations import Operation
from src.database.models.association import UserOrganization
from src.database.models.organizations import Organization


async def queue_operation(
    *,
    kind: OperationKind = OperationKind.organization_create,
    target_id: UUID,
    allocation: dict[str, int] | None = None,
) -> Operation:
    """Queue one standalone Operation through an explicit test transaction.

    Returns:
        The committed queued operation.

    """
    # Tests without a resource command transaction commit their queued work here.
    async with session_scope() as session:
        operation = await operations.enqueue(session, kind=kind, target_id=target_id, allocation=allocation)
        await session.commit()
        return operation


async def claim_operation() -> Operation | None:
    """Claim one queued Operation in a committed test transaction.

    Returns:
        The claimed operation, or None when no operation can be claimed.

    """
    async with session_scope() as session:
        operation = await operations.claim(session)
        await session.commit()
        return operation


async def complete_operation(operation: Operation) -> bool:
    """Complete one queued Operation in a committed test transaction.

    Returns:
        Whether the operation's completion transition was accepted.

    """
    async with session_scope() as session:
        completed = await operations.complete(session, operation)
        await session.commit()
        return completed


async def fail_operation(operation: Operation, reason: str = "Operation failed") -> bool:
    """Fail one queued Operation in a committed test transaction.

    Returns:
        Whether the operation's failure transition was accepted.

    """
    async with session_scope() as session:
        failed = await operations.fail(session, operation, reason)
        await session.commit()
        return failed


async def fetch_operations() -> Sequence[Operation]:
    """Fetch queued Operations through an explicit test session.

    Returns:
        The operation records selected by the fixture query.

    """
    async with session_scope() as session:
        result = await session.scalars(select(Operation).order_by(col(Operation.created_at).desc()))
        return result.all()


async def assert_no_new_operations(previous: Sequence[Operation]) -> None:
    """Assert no Operations were queued since the previous snapshot."""
    # Compare stable identifiers so ordering changes cannot mask queued work.
    current = await fetch_operations()
    before = {operation.id for operation in previous}
    after = {operation.id for operation in current}
    if before != after:
        pytest.fail(f"Queued operations changed: added {after - before}, removed {before - after}")


async def add_member(*, user: User, organization: Organization, role: OrganizationRoles) -> None:
    """Persist one Organization membership in a committed test transaction."""
    # Keep membership construction in one owner.
    membership = UserOrganization(user_id=user.id, organization_id=organization.id, role=role)

    async with session_scope() as session:
        session.add(membership)
        await session.commit()


async def create_compute() -> ComputeRegistry:
    """Persist one Compute registry with shared connection fields.

    Returns:
        The persisted compute registry with the supplied overrides.

    """
    # Keep the registry field set in one owner.
    suffix = uuid4().hex[:8]

    async with session_scope() as session:
        compute = ComputeRegistry(
            name=f"Local testing compute {suffix}",
            cluster_uid=f"local-testing-cluster-{suffix}",
            kubeconfig={"apiVersion": "v1", "clusters": []},
            gateway_url="https://gateway.example",
            database_storage_class="local-path",
            storage_endpoint="https://storage.example",
            # Fixture credentials are scoped to the synthetic storage endpoint.
            storage_access_key="controller",
            storage_secret_key=secrets.token_urlsafe(32),
        )
        session.add(compute)
        await session.commit()
        return compute


async def create_organization(owner: User, name: str = "acme", compute: ComputeRegistry | None = None) -> Organization:
    """Persist deterministic Organization fixture state without production admission.

    Returns:
        The persisted Organization owned by the supplied user.

    """
    # Use the specified registry or give the fixture independent infrastructure.
    if compute is None:
        compute = await create_compute()

    # Construct fixture rows directly rather than reproducing production quota or selection rules.
    organization = Organization(name=name, compute_id=compute.id, created_id=owner.id)
    membership = UserOrganization(user_id=owner.id, organization_id=organization.id, role=OrganizationRoles.owner)

    # Persist the Organization and owner membership in the same transaction.
    async with session_scope() as session:
        session.add(organization)
        session.add(membership)
        await session.commit()
        return organization


async def create_solution(
    organization: Organization,
    *,
    name: str = "dashboard",
    envs: dict[str, str] | None = None,
    runtime_secrets: dict[str, str] | None = None,
    catalog: Catalog | None = None,
) -> Solution:
    """Create one Solution with explicit release envs and runtime credentials.

    Returns:
        The persisted Solution with its configured revision and runtime secrets.

    Raises:
        ValueError: If the fixture Organization has no creator for release audit attribution.

    """
    # Release fixtures need a real creator for audit attribution.
    if organization.created_id is None:
        msg = "Test organization must have a creator"
        raise ValueError(msg)

    metadata = LongLinkMetadata(
        image=Image("ghcr.io/longlink/dashboard@sha256:test"),
        permissions=catalog if catalog is not None else Catalog(endpoints=[]),
    )
    payload = SolutionCreate(name=name, image=Image("ghcr.io/longlink/dashboard:latest"), envs=envs or {})

    async with session_scope() as session:
        solution = await solutions.create(
            session,
            organization.id,
            payload,
            # Attribute release creation to the fixture Organization's actual creator.
            user_id=organization.created_id,
            inspected=(metadata, None),
        )
        solution.secrets = runtime_secrets or {}
        if catalog is not None:
            if solution.desired_revision_id is None:
                pytest.fail("Cannot deploy a catalog without a desired revision")
            solution.deployed_revision_id = solution.desired_revision_id
        await session.commit()
        return solution
