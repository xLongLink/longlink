import pytest
import asyncio
import psycopg
import secrets
import sqlalchemy
from uuid import UUID, uuid4
from pathlib import Path
from datetime import UTC, datetime
from longlink import User
from src.utils import postgres
from contextlib import AbstractAsyncContextManager, asynccontextmanager
from sqlalchemy import text
from unittest.mock import AsyncMock
from sqlalchemy.exc import DBAPIError
from collections.abc import Callable, AsyncGenerator
from sqlalchemy.engine import URL
from sqlalchemy.dialects import postgresql
from sqlalchemy.ext.asyncio import AsyncConnection, create_async_engine
from tests.kubernetes.test_tls import CERTIFICATE
from sqlalchemy.dialects.postgresql import insert
from testcontainers.community.postgres import PostgresContainer

type RuntimeConnection = Callable[[str, str], AbstractAsyncContextManager[AsyncConnection]]


async def test_postgres_tunnel_keeps_tls_hostname_and_removes_temporary_ca(monkeypatch: pytest.MonkeyPatch) -> None:
    """Keep hostname verification enabled even when transport uses a local tunnel."""
    # Arrange
    url = URL.create(
        "postgresql+psycopg",
        host="database.internal",
        port=15432,
        username="postgres",
        password=secrets.token_urlsafe(32),
        query={"hostaddr": "127.0.0.1", "sslmode": "disable"},
    )
    adapter = postgres.Postgres(url, certificate=CERTIFICATE)
    connect = AsyncMock(side_effect=OSError("database unavailable"))
    monkeypatch.setattr(psycopg.AsyncConnection, "connect", connect)

    # Act
    with pytest.raises(OSError, match="database unavailable"):
        async with adapter.connection("tenant"):
            pytest.fail("A failed connection must not enter the tenant transaction")

    # Assert
    assert connect.await_args is not None
    parameters = connect.await_args.kwargs
    assert parameters["host"] == "database.internal"
    assert parameters["hostaddr"] == "127.0.0.1"
    assert parameters["sslmode"] == "verify-full"
    assert parameters["dbname"] == "tenant"
    assert parameters["options"] == "-c timezone=UTC"
    assert not await asyncio.to_thread(Path(parameters["sslrootcert"]).exists)


@pytest.fixture
def postgres_database(postgres_server: PostgresContainer) -> tuple[postgres.Postgres, UUID, UUID]:
    """Provide SQL provisioning with fresh database and runtime-role identities for each test.

    Returns:
        The PostgreSQL adapter, Organization UUID, and Solution UUID for the isolated database.

    """
    # Isolate Organization databases and cluster-wide roles without restarting PostgreSQL.
    organization_id = uuid4()
    solution_id = uuid4()
    url = URL.create(
        "postgresql+psycopg",
        host=postgres_server.get_container_host_ip(),
        port=postgres_server.get_exposed_port(5432),
        username="longlink",
        password=postgres_server.password,
    )
    adapter = postgres.Postgres(url)
    return adapter, organization_id, solution_id


@pytest.fixture
def runtime_connection(
    postgres_database: tuple[postgres.Postgres, UUID, UUID],
    postgres_server: PostgresContainer,
) -> RuntimeConnection:
    """Provide independent runtime transactions with engine disposal on every exit.

    Returns:
        A transaction context factory using the supplied runtime credentials.

    """
    url = URL.create(
        "postgresql+psycopg",
        host=postgres_server.get_container_host_ip(),
        port=int(postgres_server.get_exposed_port(5432)),
        database=postgres_database[1].hex,
        query={"sslmode": "disable", "options": "-c timezone=UTC"},
    )

    @asynccontextmanager
    async def connect(username: str, password: str) -> AsyncGenerator[AsyncConnection]:
        """Own a credentialed engine until its transaction commits or rolls back.

        Yields:
            The independently authenticated runtime connection.

        """
        engine = create_async_engine(url.set(username=username, password=password))
        try:
            async with engine.begin() as connection:
                yield connection
        finally:
            await engine.dispose()

    return connect


# Provisioning must preserve schema and role ownership across retries.
@pytest.mark.integration
async def test_postgres_creates_idempotent_runtime_schema_with_local_users(
    postgres_database: tuple[postgres.Postgres, UUID, UUID],
    runtime_connection: RuntimeConnection,
) -> None:
    """Keep runtime users writable locally and isolated from sibling Solutions."""
    # Arrange
    adapter, organization_id, solution_id = postgres_database
    active_user = {"id": UUID(int=1), "name": "Owner User", "email": "owner@example.com", "avatar": "", "updated_at": datetime.now(UTC)}
    await adapter.prepare_organization_database(organization_id)
    await adapter.prepare_organization_database(organization_id)
    runtime_password = secrets.token_urlsafe(32)
    sibling_id = UUID("55555555-5555-5555-5555-555555555555")
    sibling_password = secrets.token_urlsafe(32)
    sibling_username = await adapter.solution_schema(organization_id, sibling_id, sibling_password)

    # Compile sibling identifiers separately from bound query values.
    sibling_users = sqlalchemy.table("users", sqlalchemy.column("name"), schema=sibling_id.hex)
    sibling_items = sqlalchemy.table("sibling_items", sqlalchemy.column("id"), sqlalchemy.column("name"), schema=sibling_id.hex)

    async with runtime_connection(sibling_username, sibling_password) as connection:
        # Seed a distinct schema to exercise cross-Solution isolation.
        await connection.execute(text("CREATE TABLE sibling_items (id integer PRIMARY KEY, name text)"))

        # Seed sibling-owned data to detect accidental cross-schema access.
        await connection.execute(text("INSERT INTO sibling_items (id, name) VALUES (1, 'Sibling')"))
        await connection.run_sync(User.metadata.tables["users"].create)
        await connection.execute(insert(User).values(**{**active_user, "name": "Sibling User"}))

    # Act
    runtime_username = await adapter.solution_schema(organization_id, solution_id, runtime_password)
    assert await adapter.solution_schema(organization_id, solution_id, runtime_password) == runtime_username
    async with runtime_connection(runtime_username, runtime_password) as connection:
        await connection.execute(text("CREATE TABLE runtime_items (id integer PRIMARY KEY, name text)"))
        await connection.execute(text("INSERT INTO runtime_items (id, name) VALUES (1, 'Widget')"))
        await connection.execute(text("UPDATE runtime_items SET name = 'Updated Widget' WHERE id = 1"))
        runtime_name = await connection.scalar(text("SELECT name FROM runtime_items WHERE id = 1"))
        await connection.run_sync(User.metadata.tables["users"].create)

        # Runtime users can update their own schema's local profile table.
        await connection.execute(insert(User).values(**active_user))
        await connection.execute(text("UPDATE users SET name = 'Updated User' WHERE id = :id"), {"id": active_user["id"]})
        local_name = await connection.scalar(text("SELECT name FROM users WHERE id = :id"), {"id": active_user["id"]})

    with pytest.raises(DBAPIError) as error:
        async with runtime_connection(runtime_username, runtime_password) as connection:
            await connection.execute(sqlalchemy.select(sibling_users.c.name))
    assert getattr(error.value.orig, "sqlstate", None) == "42501"

    with pytest.raises(DBAPIError) as error:
        async with runtime_connection(runtime_username, runtime_password) as connection:
            await connection.execute(sqlalchemy.select(sibling_items.c.name).where(sibling_items.c.id == 1))
    assert getattr(error.value.orig, "sqlstate", None) == "42501"

    with pytest.raises(DBAPIError) as error:
        async with runtime_connection(runtime_username, runtime_password) as connection:
            await connection.execute(sqlalchemy.update(sibling_items).where(sibling_items.c.id == 1).values(name="Changed"))
    assert getattr(error.value.orig, "sqlstate", None) == "42501"

    async with runtime_connection(sibling_username, sibling_password) as connection:
        sibling_name = await connection.scalar(text("SELECT name FROM sibling_items WHERE id = 1"))
        sibling_user = await connection.scalar(text("SELECT name FROM users WHERE id = :id"), {"id": active_user["id"]})

    # Assert
    assert runtime_name == "Updated Widget"
    assert sibling_name == "Sibling"
    assert runtime_username.startswith("longlink_")
    assert len(runtime_username) <= postgresql.dialect.max_identifier_length
    assert local_name == "Updated User"
    assert sibling_user == "Sibling User"


# Tenant cleanup removes runtime access without requiring a one-shot execution.
@pytest.mark.integration
async def test_postgres_removes_runtime_identity_and_tolerates_repeated_schema_cleanup(
    postgres_database: tuple[postgres.Postgres, UUID, UUID],
    runtime_connection: RuntimeConnection,
) -> None:
    """Repeatedly remove a populated runtime schema and role while preserving its sibling."""
    # Arrange
    adapter, organization_id, solution_id = postgres_database
    await adapter.prepare_organization_database(organization_id)
    runtime_password = secrets.token_urlsafe(32)
    sibling_id = UUID("55555555-5555-5555-5555-555555555555")
    sibling_password = secrets.token_urlsafe(32)
    runtime_username = await adapter.solution_schema(organization_id, solution_id, runtime_password)
    sibling_username = await adapter.solution_schema(organization_id, sibling_id, sibling_password)

    # Keep the surviving schema explicitly bound to the sibling identifier.
    sibling_items = sqlalchemy.table("sibling_items", sqlalchemy.column("id"), sqlalchemy.column("name"), schema=sibling_id.hex)
    async with runtime_connection(runtime_username, runtime_password) as connection:
        await connection.execute(text("CREATE TABLE runtime_items (id integer PRIMARY KEY, name text)"))
        await connection.execute(text("INSERT INTO runtime_items (id, name) VALUES (1, 'Widget')"))

    async with runtime_connection(sibling_username, sibling_password) as connection:
        await connection.execute(text("CREATE TABLE sibling_items (id integer PRIMARY KEY, name text)"))

        # Retain sibling-owned data to verify cleanup isolation.
        await connection.execute(text("INSERT INTO sibling_items (id, name) VALUES (1, 'Sibling')"))

    async with adapter.connection("postgres") as conn:
        role_before_cleanup = await conn.scalar(text("SELECT rolname FROM pg_roles WHERE rolname = :role"), {"role": runtime_username})
    assert role_before_cleanup == runtime_username

    # Act
    for _ in range(2):
        await adapter.delete_solution_schema(organization_id, solution_id)

        # Assert
        async with adapter.connection(organization_id.hex) as conn:
            role_after_cleanup = await conn.scalar(text("SELECT rolname FROM pg_roles WHERE rolname = :role"), {"role": runtime_username})
            schema_after_cleanup = await conn.scalar(
                text("SELECT nspname FROM pg_namespace WHERE nspname = :schema"),
                {"schema": solution_id.hex},
            )
        assert role_after_cleanup is None
        assert schema_after_cleanup is None

        # Sibling credentials must remain usable after another tenant's cleanup.
        async with runtime_connection(sibling_username, sibling_password) as connection:
            # Check the actual connected role and schema after cleanup.
            current_role = await connection.scalar(text("SELECT current_user"))
            current_schema = await connection.scalar(text("SELECT current_schema()"))
            sibling_name = await connection.scalar(sqlalchemy.select(sibling_items.c.name).where(sibling_items.c.id == 1))
        assert current_role == sibling_username
        assert current_schema == sibling_id.hex
        assert sibling_name == "Sibling"
