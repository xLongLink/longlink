import contextlib
from typing import Protocol
from src.utils import urls
from sqlalchemy import event
from collections.abc import AsyncGenerator
from src.environments import env
from longlink.database import audit
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker, create_async_engine
from src.database.models.base import AuditTable

Session: async_sessionmaker[AsyncSession] | None = None


class SQLiteConnection(Protocol):
    """Describe the DBAPI operation used to enable SQLite foreign keys."""

    def execute(self, statement: str) -> object:
        """Execute one SQLite statement."""


def enable_sqlite_foreign_keys(engine: AsyncEngine) -> None:
    """Enable foreign-key enforcement for every connection on one SQLite engine."""

    # SQLite disables foreign keys by default, unlike Platform production databases.
    @event.listens_for(engine.sync_engine, "connect")
    def configure_connection(connection: SQLiteConnection, _record: object) -> None:
        """Enable foreign keys before SQLite connections serve queries."""
        connection.execute("PRAGMA foreign_keys=ON")


def get_session() -> async_sessionmaker[AsyncSession]:
    """Return a SQLAlchemy sessionmaker instance.

    Returns:
        The process-owned async session factory, initializing its engine if needed.

    """
    global Session

    # Reuse the initialized session factory.
    if Session is not None:
        return Session

    connection = urls.database(env.DATABASE_URL)

    # Prevent database exceptions and SQL logging from exposing bound configuration values.
    engine_kwargs: dict[str, object] = {"connect_args": connection.connect_args, "hide_parameters": True}

    # Keep connection health checks and reuse policies limited to network databases.
    if not connection.url.drivername.startswith("sqlite+"):
        engine_kwargs["pool_pre_ping"] = True
        engine_kwargs["pool_recycle"] = 20
        engine_kwargs["pool_use_lifo"] = True

    # Match PostgreSQL semantics and avoid InnoDB absent-key gap-lock deadlocks.
    if connection.url.drivername == "mysql+aiomysql":
        engine_kwargs["isolation_level"] = "READ COMMITTED"

    engine = create_async_engine(connection.url, **engine_kwargs)

    # Match production referential integrity for SQLite development databases.
    if connection.url.drivername.startswith("sqlite+"):
        enable_sqlite_foreign_keys(engine)

    Session = async_sessionmaker(engine, expire_on_commit=False)

    return Session


async def dispose_engine() -> None:
    """Release the shared Platform database engine during shutdown."""
    global Session

    # Detach state before disposal so a later application startup creates a new engine.
    session_factory = Session
    Session = None

    # Release the engine owned by the detached session factory.
    engine = session_factory.kw.get("bind") if session_factory is not None else None
    if isinstance(engine, AsyncEngine):
        await engine.dispose()


async def session_dependency() -> AsyncGenerator[AsyncSession, None]:
    """Yield one SQLAlchemy session from the shared session factory.

    Yields:
        A caller-scoped session, closed on exit without implicitly committing the caller's work.

    """
    session_factory = get_session()

    # Open one session for the caller's scoped work.
    async with session_factory() as session:
        yield session  # ruff: ignore[yield-in-context-manager-in-async-generator]


session_scope = contextlib.asynccontextmanager(session_dependency)


# Register shared audit listeners after the Platform audit models are available.
audit.install_listener(AuditTable)
