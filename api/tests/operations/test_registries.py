import json
import base64
import pytest
from uuid import UUID
from fastapi import HTTPException
from factories import create_organization
from src.utils import images
from unittest.mock import AsyncMock, create_autospec
from sqlalchemy.orm import object_session
from src.operations import registries
from tests.conftest import async_items, kubernetes_client
from collections.abc import AsyncIterable
from src.models.types import Image
from src.models.metadata import LongLinkMetadata
from longlink.permissions import Catalog
from src.database.session import session_scope
from src.database.models.users import User
from src.database.models.registries import RegistryConnection


async def test_private_image_fallback_never_uses_foreign_credentials(
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Retry denied local credentials without disclosing another Organization's token."""
    # Arrange
    organization = await create_organization(users[0])
    foreign_organization = await create_organization(users[2], name="foreign")

    # Put foreign credentials first so removing tenant scoping cannot hide behind local success.
    foreign = RegistryConnection(id=UUID(int=1), organization_id=foreign_organization.id, username="foreign", credential="foreign-token")
    denied = RegistryConnection(id=UUID(int=2), organization_id=organization.id, username="denied", credential="denied-token")
    accepted = RegistryConnection(id=UUID(int=3), organization_id=organization.id, username="accepted", credential="accepted-token")
    async with session_scope() as session:
        session.add_all([foreign, denied, accepted])
        await session.commit()
    image = Image("ghcr.io/acme/private:latest")
    metadata = LongLinkMetadata(image=Image("ghcr.io/acme/private@sha256:resolved"), permissions=Catalog(endpoints=[]))
    attempts: list[str | None] = []

    def required_metadata(requested: Image, connection: RegistryConnection | None = None) -> LongLinkMetadata:
        """Model anonymous denial, a rejected local token, and an accepted local token.

        Returns:
            The configured image metadata for the accepted local connection.

        Raises:
            HTTPException: With status 403 for anonymous access or the rejected credential.

        """
        assert requested == image
        if connection is not None:
            assert object_session(connection) is None
        attempts.append(connection.credential if connection is not None else None)
        if connection is None or connection.id == denied.id:
            raise HTTPException(status_code=403, detail="Registry denied access")
        assert connection.organization_id == organization.id
        assert connection.id == accepted.id
        return metadata

    # Replace only external registry inspection, leaving credential selection real.
    monkeypatch.setattr(images, "required_metadata", AsyncMock(side_effect=required_metadata))

    # Act
    result = await registries.inspect(organization.id, image)

    # Assert
    assert result == (metadata, accepted.id)
    assert attempts == [None, "denied-token", "accepted-token"]


@pytest.mark.parametrize("failure_after_authentication", [False, True])
async def test_private_image_fallback_stops_on_invalid_metadata(
    users: tuple[User, User, User],
    monkeypatch: pytest.MonkeyPatch,
    *,
    failure_after_authentication: bool,
) -> None:
    """Propagate invalid metadata without sending any further saved credentials."""
    # Arrange
    organization = await create_organization(users[0])
    first = RegistryConnection(id=UUID(int=1), organization_id=organization.id, username="first", credential="first-token")
    later = RegistryConnection(id=UUID(int=2), organization_id=organization.id, username="later", credential="later-token")
    async with session_scope() as session:
        session.add_all([first, later])
        await session.commit()
    failure = HTTPException(status_code=422, detail="Image is missing required LongLink metadata")
    attempts: list[str | None] = []

    def required_metadata(_image: Image, connection: RegistryConnection | None = None) -> LongLinkMetadata:
        """Deny anonymous access only for the credentialed failure scenario.

        Raises:
            HTTPException: With status 403 on the anonymous attempt when testing credential fallback.

        """
        attempts.append(connection.credential if connection is not None else None)
        if connection is None and failure_after_authentication:
            raise HTTPException(status_code=403, detail="Registry denied access")
        raise failure

    monkeypatch.setattr(images, "required_metadata", AsyncMock(side_effect=required_metadata))

    # Act
    with pytest.raises(HTTPException, match="422: Image is missing required LongLink metadata") as raised:
        await registries.inspect(organization.id, Image("ghcr.io/acme/private:latest"))

    # Assert
    assert raised.value is failure
    assert attempts == ([None, "first-token"] if failure_after_authentication else [None])


async def test_registry_synchronization_updates_active_secret_and_removes_stale_credentials(
    monkeypatch: pytest.MonkeyPatch,
    users: tuple[User, User, User],
) -> None:
    """Publish current credentials under stable names and prune only removed connections."""
    # Arrange
    owner, _, foreign_owner = users
    organization = await create_organization(owner)
    foreign_organization = await create_organization(foreign_owner, name="foreign")
    connection = RegistryConnection(organization_id=organization.id, username="acme", credential="rotated-token")
    foreign_connection = RegistryConnection(organization_id=foreign_organization.id, username="foreign-account", credential="foreign-token")
    async with session_scope() as session:
        session.add_all([connection, foreign_connection])
        await session.commit()
    api = kubernetes_client()
    active_name = f"registry-{connection.id}"

    # Record Secret reconciliation without connecting to a cluster.
    applied: list[dict] = []
    deleted: list[str] = []

    def apply(secret: registries.Secret) -> None:
        """Capture the Kubernetes write without changing credential generation."""
        applied.append(secret.raw)

    def listed(**kwargs: object) -> AsyncIterable[registries.Secret]:
        """Return only credentials managed by this Organization's synchronization.

        Returns:
            The retained and stale managed registry Secrets for synchronization.

        """
        assert kwargs["namespace"] == f"longlink-compute-{organization.id.hex}"
        assert kwargs["label_selector"] == registries.REGISTRY_LABEL
        return async_items([registries.Secret(active_name, api=api), registries.Secret("registry-removed", api=api)])

    def delete(secret: registries.Secret) -> None:
        """Record destructive Kubernetes I/O."""
        deleted.append(secret.name)

    monkeypatch.setattr(registries.Secret, "apply", create_autospec(registries.Secret.apply, side_effect=apply))
    monkeypatch.setattr(registries.Secret, "list", listed)
    monkeypatch.setattr(registries.Secret, "delete", create_autospec(registries.Secret.delete, side_effect=delete))

    # Act
    await registries.synchronize(api, organization.id)

    # Assert
    assert len(applied) == 1
    secret = applied[0]
    assert secret["metadata"] == {
        "name": active_name,
        "namespace": f"longlink-compute-{organization.id.hex}",
        "labels": {registries.REGISTRY_LABEL: str(connection.id)},
    }
    assert secret["type"] == "kubernetes.io/dockerconfigjson"
    assert json.loads(secret["stringData"][".dockerconfigjson"]) == {
        # The applied Secret must contain the rotated pull credential.
        "auths": {"ghcr.io": {"auth": base64.b64encode(b"acme:rotated-token").decode()}},
    }

    # Stale registry Secrets are removed after current credentials are applied.
    assert deleted == ["registry-removed"]


async def test_registry_synchronization_preserves_secrets_when_publication_fails(
    monkeypatch: pytest.MonkeyPatch,
    users: tuple[User, User, User],
) -> None:
    """Propagate failed credential publication without pruning existing Secrets."""
    # Arrange
    organization = await create_organization(users[1])
    connection = RegistryConnection(organization_id=organization.id, username="acme", credential="rotated-token")
    async with session_scope() as session:
        session.add(connection)
        await session.commit()
    api = kubernetes_client()
    failure = RuntimeError("Secret publication failed")
    deleted: list[str] = []

    def apply(secret: registries.Secret) -> None:
        """Fail only the publication of the real active credential Secret."""
        assert secret.name == f"registry-{connection.id}"
        raise failure

    def listed(**kwargs: object) -> AsyncIterable[registries.Secret]:
        """Expose a stale Secret that must survive a failed publication.

        Returns:
            The stale managed registry Secret.

        """
        assert kwargs["namespace"] == f"longlink-compute-{organization.id.hex}"
        assert kwargs["label_selector"] == registries.REGISTRY_LABEL
        return async_items([registries.Secret("registry-removed", api=api)])

    def delete(secret: registries.Secret) -> None:
        """Record destructive Kubernetes I/O without contacting a cluster."""
        deleted.append(secret.name)

    monkeypatch.setattr(registries.Secret, "apply", create_autospec(registries.Secret.apply, side_effect=apply))
    monkeypatch.setattr(registries.Secret, "list", listed)
    monkeypatch.setattr(registries.Secret, "delete", create_autospec(registries.Secret.delete, side_effect=delete))

    # Act
    with pytest.raises(RuntimeError, match="Secret publication failed") as error:
        await registries.synchronize(api, organization.id)

    # Assert
    assert error.value is failure
    assert deleted == []
