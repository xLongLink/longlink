from http import HTTPStatus
from httpx2 import AsyncClient
from src.database.models.users import User


async def test_workstations_reject_account_switch(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    users: tuple[User, User, User],
) -> None:
    """Reject stale workstation reads while allowing the current account and legacy clients."""
    # Arrange
    path = "/api/v1/workstations"
    owner = clients[0]

    # Act
    stale = await owner.get(path, headers={"X-LongLink-Account": str(users[1].id)})
    current = await owner.get(path, headers={"X-LongLink-Account": str(users[0].id)})
    legacy = await owner.get(path)

    # Assert
    assert stale.status_code == HTTPStatus.UNAUTHORIZED
    assert stale.json() == {"detail": "Not authenticated"}
    assert current.status_code == legacy.status_code == HTTPStatus.OK
    assert current.json() == legacy.json() == []


async def test_pair_and_revoke(clients: tuple[AsyncClient, AsyncClient, AsyncClient]) -> None:
    """Restrict device registration, project access and revocation to their respective credentials."""
    # Arrange
    owner, other, machine = clients
    path = "/api/v1/workstations"
    code = (await owner.post(f"{path}/code", json={"name": " Office "})).json()
    pairing = {"name": "Laptop", "code": code}
    project = {"name": "Notes", "origin": "https://notes.example.com"}
    routes = [{**project, "ticket": "a" * 64}]

    # Act
    pending = await owner.get(path)
    registration = await machine.post(f"{path}/pair", json=pairing)
    headers = {"Authorization": f"Bearer {registration.json()['token']}"}
    replay = await machine.post(f"{path}/pair", json=pairing)
    heartbeat = await machine.put(f"{path}/heartbeat", headers=headers, json=routes)
    devices = (await owner.get(path)).json()
    device = f"{path}/{devices[0]['id']}"
    await other.delete(device)
    denied = await other.post(f"{device}/access", json=project)
    access = await owner.post(f"{device}/access", json=project)
    await owner.delete(device)
    revoked = await machine.put(f"{path}/heartbeat", headers=headers, json=routes)

    # Assert
    assert pending.json() == []
    assert devices[0]["name"] == "Office"
    assert replay.status_code == HTTPStatus.UNAUTHORIZED
    assert heartbeat.status_code == HTTPStatus.NO_CONTENT
    assert devices[0]["projects"] == [project]
    assert devices[0]["online"]
    assert denied.status_code == HTTPStatus.NOT_FOUND
    assert access.json() == routes[0]["ticket"]
    assert revoked.status_code == HTTPStatus.UNAUTHORIZED
    assert (await owner.get(path)).json() == []


async def test_disconnect_device(clients: tuple[AsyncClient, AsyncClient, AsyncClient]) -> None:
    """Disconnect one workstation without affecting another on the same account."""
    # Arrange
    owner, machine, _ = clients
    path = "/api/v1/workstations"
    devices = []
    for name in ("Desktop", "Laptop"):
        code = (await owner.post(f"{path}/code")).json()
        response = await machine.post(f"{path}/pair", json={"code": code, "name": name})
        devices.append(response.json()["token"])

    # Act
    await machine.delete(path, headers={"Authorization": f"Bearer {devices[0]}"})
    remaining = (await owner.get(path)).json()

    # Assert
    assert [device["name"] for device in remaining] == ["Laptop"]


async def test_tunnel_status_controls_access(clients: tuple[AsyncClient, AsyncClient, AsyncClient]) -> None:
    """Preserve known projects but withhold tickets until the tunnel is ready."""
    # Arrange
    owner, machine, _ = clients
    path = "/api/v1/workstations"
    code = (await owner.post(f"{path}/code")).json()
    registration = await machine.post(f"{path}/pair", json={"code": code, "name": "Desktop"})
    headers = {"Authorization": f"Bearer {registration.json()['token']}"}
    project = {"name": "Notes", "origin": "https://notes.example.com"}
    routes = [{**project, "ticket": "a" * 64}]
    device = (await owner.get(path)).json()[0]
    assert device["status"] == "offline"
    access = f"{path}/{device['id']}/access"
    await machine.put(f"{path}/heartbeat", headers=headers, json=routes)

    # Act
    for status in ("provisioning", "connecting"):
        await machine.put(f"{path}/heartbeat?status={status}", headers=headers, json=[])
        current = (await owner.get(path)).json()[0]
        assert current["status"] == status
        assert not current["online"]
        assert current["projects"] == [project]
        assert (await owner.post(access, json=project)).status_code == HTTPStatus.NOT_FOUND

    # Assert
    await machine.put(f"{path}/heartbeat?status=online", headers=headers, json=routes)
    assert (await owner.get(path)).json()[0]["status"] == "online"
    assert (await owner.post(access, json=project)).status_code == HTTPStatus.OK
