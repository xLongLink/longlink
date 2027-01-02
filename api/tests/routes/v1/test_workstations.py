from http import HTTPStatus
from httpx2 import AsyncClient


async def test_pair_and_revoke(clients: tuple[AsyncClient, AsyncClient, AsyncClient]) -> None:
    """Restrict device registration, project access and revocation to their respective credentials."""
    # Arrange
    owner, other, machine = clients
    path = "/api/v1/workstations"
    code = (await owner.post(f"{path}/code")).json()
    pairing = {"name": "Laptop", "code": code}
    project = {"name": "Notes", "origin": "https://notes.example.com"}
    routes = [{**project, "ticket": "a" * 64}]

    # Act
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
