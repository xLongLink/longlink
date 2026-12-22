import ssl
import pytest
import asyncio
from typing import Literal
from sqlmodel import SQLModel, select
from contextlib import asynccontextmanager
from sqlalchemy import text, event, literal
from collections.abc import AsyncGenerator
from longlink.database import base as database_base
from sqlalchemy.engine import URL, make_url
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncConnection, create_async_engine
from longlink.utils.settings import Envs


@pytest.mark.parametrize(
    ("environment", "expected_url"),
    [
        pytest.param("testing", make_url("sqlite+aiosqlite:///:memory:"), id="testing"),
        pytest.param("development", make_url("sqlite+aiosqlite:///./dev.db"), id="development"),
        pytest.param(
            "production",
            URL.create("postgresql+asyncpg", username="solution", host="db", port=5432, database="longlink"),
            # Production connections receive schema and TLS configuration.
            id="production",
        ),
    ],
)
async def test_create_engine_selects_database_url_and_options(
    monkeypatch: pytest.MonkeyPatch,
    ca_certificate: str,
    environment: Literal["testing", "development", "production"],
    production_settings: dict[str, str | int],
    expected_url: URL,
) -> None:
    """Use environment-specific database URLs and engine options."""
    # Arrange environment-specific inputs with a real production CA.
    settings = production_settings | {"DATABASE_CERTIFICATE": ca_certificate} if environment == "production" else {"ENV": environment}
    if environment == "production":
        expected_url = expected_url.set(password=str(production_settings["DATABASE_PASSWORD"]))
    env = Envs.model_validate(settings)

    # Record settings while constructing a real engine without connecting.
    captured: list[dict[str, object]] = []

    def record_create_async_engine(database_url: URL, **kwargs: object) -> AsyncEngine:
        """Record async engine settings and forward them to SQLAlchemy.

        Returns
        -------
        AsyncEngine
            Real SQLAlchemy engine using the captured connection settings.

        """
        # Preserve the exact arguments accepted by the real engine factory.
        captured.append(kwargs)
        return create_async_engine(database_url, **kwargs)

    monkeypatch.setattr(database_base, "create_async_engine", record_create_async_engine)

    # Act
    engine = database_base.create_engine(env)

    try:
        # Assert
        assert engine.url == expected_url
        assert engine.sync_engine.hide_parameters is True
        [engine_kwargs] = captured

        # Preserve schema isolation, UTC timestamps, and verified TLS.
        if env.ENV == "production":
            connect_args = engine_kwargs["connect_args"]
            assert isinstance(connect_args, dict)
            server_settings = connect_args["server_settings"]
            assert server_settings["timezone"] == "UTC"
            assert server_settings["search_path"] == '"solution"'
            certificate_context = connect_args["ssl"]
            assert isinstance(certificate_context, ssl.SSLContext)
            assert certificate_context.verify_mode == ssl.CERT_REQUIRED

            # Custom trust must not disable hostname verification.
            assert certificate_context.check_hostname is True
            assert ssl.PEM_cert_to_DER_cert(ca_certificate) in certificate_context.get_ca_certs(binary_form=True)
    finally:
        # Release the real engine even when an assertion fails.
        await engine.dispose()


async def test_concurrent_sessions_share_a_usable_engine_until_disposal() -> None:
    """Share one usable engine and initialize a fresh one after disposal."""
    # Arrange
    database = database_base.Database(Envs(ENV="testing"))

    async def open_session() -> AsyncEngine | AsyncConnection | None:
        """Query through an SDK-managed session and return its public bind.

        Returns
        -------
        AsyncEngine | AsyncConnection | None
            Public session bind after the query completes.

        """
        async with database.session() as session:
            result = await session.exec(select(literal(1)))
            assert result.one() == 1
            return session.bind

    try:
        # Act
        first_engine, second_engine = await asyncio.gather(open_session(), open_session())

        # Assert
        assert first_engine is not None
        assert second_engine is first_engine

        # Dispose the cached resources, then verify a later session recreates them.
        await database.dispose()
        fresh_engine = await open_session()
        assert fresh_engine is not None
        assert fresh_engine is not first_engine
    finally:
        await database.dispose()


async def test_session_disposes_sqlite_engine_after_schema_initialization_failure(monkeypatch: pytest.MonkeyPatch) -> None:
    """Release SQLite resources when automatic schema creation fails."""
    # Arrange
    engine = database_base.create_engine(Envs(ENV="testing"))
    original_pool = engine.pool
    closed_connections: list[object] = []
    failure = RuntimeError("schema unavailable")

    def fail_schema_creation(_connection: object) -> None:
        """Fail only schema creation inside the real SQLite transaction."""
        # Preserve the exact initialization error for the caller.
        raise failure

    def record_connection_close(connection: object, _record: object) -> None:
        """Observe SQLite connection release through SQLAlchemy's pool event."""
        # Record real pool cleanup without replacing disposal.
        closed_connections.append(connection)

    event.listen(engine.sync_engine, "close", record_connection_close)
    monkeypatch.setattr(SQLModel.metadata, "create_all", fail_schema_creation)
    monkeypatch.setattr(database_base, "create_engine", lambda _env: engine)
    database = database_base.Database(Envs(ENV="testing"))

    try:
        # Act and assert
        with pytest.raises(RuntimeError) as error:
            async with database.session():
                pass
        assert error.value is failure

        # Failed initialization closes its connections and replaces the old pool.
        assert len(closed_connections) == 1
        assert engine.pool is not original_pool
    finally:
        # Release resources even if the disposal regression assertions fail.
        await engine.dispose()


@asynccontextmanager
async def timed_initialization(
    database: database_base.Database,
    deadline: asyncio.Timeout,
    body_entered: asyncio.Event,
) -> AsyncGenerator[asyncio.Task[None]]:
    """Own the timed session task until cancellation cleanup completes.

    Yields
    ------
    asyncio.Task[None]
        Initialization task whose deadline the caller can arm.

    """

    async def open_session() -> None:
        """Initialize the database under the caller-controlled deadline."""
        async with deadline, database.session():
            body_entered.set()

    task = asyncio.create_task(open_session())
    try:
        yield task
    finally:
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)


async def test_session_disposes_sqlite_engine_after_initialization_timeout(monkeypatch: pytest.MonkeyPatch) -> None:
    """Clean up cancelled schema initialization and allow the same database to retry."""
    # Arrange
    engine = database_base.create_engine(Envs(ENV="testing"))
    original_pool = engine.pool
    closed_connections: list[object] = []
    schema_started = asyncio.Event()
    schema_release = asyncio.Event()
    schema_connection: AsyncConnection | None = None
    body_entered = asyncio.Event()
    initialization_timeout = asyncio.timeout(None)
    database = database_base.Database(Envs(ENV="testing"))

    def record_connection_close(connection: object, _record: object) -> None:
        """Observe real SQLite connection closure without replacing cleanup."""
        # Record disposal through SQLAlchemy's real pool event.
        closed_connections.append(connection)

    async def suspend_schema_creation(connection: AsyncConnection, create_all: object) -> None:
        """Suspend only schema creation after the real connection has opened."""
        # Keep the transaction and all cancellation cleanup real.
        nonlocal schema_connection
        assert create_all == SQLModel.metadata.create_all
        schema_connection = connection
        schema_started.set()
        await schema_release.wait()

    event.listen(engine.sync_engine, "close", record_connection_close)

    try:
        # Act with a scoped suspension seam and a bounded diagnostic watchdog.
        with monkeypatch.context() as suspended_initialization:
            suspended_initialization.setattr(database_base, "create_engine", lambda _env: engine)
            suspended_initialization.setattr(AsyncConnection, "run_sync", suspend_schema_creation)
            async with timed_initialization(database, initialization_timeout, body_entered) as task:
                # Cancel only after schema creation has actually started.
                async with asyncio.timeout(5):
                    await schema_started.wait()
                    initialization_timeout.reschedule(asyncio.get_running_loop().time())

                    # Await the real cancelled initialization task and preserve its timeout error.
                    with pytest.raises(TimeoutError) as error:
                        await task

                # Assert cleanup happened before any test finalizer could dispose the engine.
                assert initialization_timeout.expired()
                assert isinstance(error.value.__cause__, asyncio.CancelledError)
                assert not body_entered.is_set()
                assert schema_connection is not None
                assert schema_connection.closed
                assert len(closed_connections) == 1
                assert engine.pool is not original_pool

        # Restore schema creation and prove the same Database can initialize and query.
        async with database.session() as database_session:
            assert await database_session.scalar(text("SELECT 1")) == 1
    finally:
        # Release failed and recovered engines even when the test fails.
        await engine.dispose()
        await database.dispose()
