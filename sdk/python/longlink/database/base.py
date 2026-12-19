import ssl
import asyncio
from uuid import UUID
from typing import ClassVar
from datetime import UTC, datetime
from sqlmodel import Field, SQLModel
from contextlib import asynccontextmanager
from sqlalchemy.orm import relationship, declared_attr
from collections.abc import AsyncGenerator
from longlink.database import audit
from sqlalchemy.engine import URL, make_url
from sqlalchemy.dialects import sqlite, postgresql
from sqlalchemy.ext.asyncio import AsyncEngine, create_async_engine
from longlink.database.users import User
from longlink.utils.settings import Envs
from sqlmodel.ext.asyncio.session import AsyncSession

LOCAL_USER_ID = UUID("00000000-0000-0000-0000-000000000001")


class Audit(SQLModel):
    """Base SQLModel for Solution tables that track Platform users."""

    # Audit timestamps
    # The flush listener supplies required values before persistence.
    created_at: datetime = Field(default=None, nullable=False)
    updated_at: datetime = Field(default=None, nullable=False)

    # Audit user identifiers
    created_id: UUID = Field(default=None, nullable=False, foreign_key="users.id")
    updated_id: UUID = Field(default=None, nullable=False, foreign_key="users.id")

    # Audit user relationships
    created_by: ClassVar[declared_attr[User]] = declared_attr(
        lambda cls: relationship(User, foreign_keys=[cls.created_id], lazy="selectin"),
    )
    updated_by: ClassVar[declared_attr[User]] = declared_attr(
        lambda cls: relationship(User, foreign_keys=[cls.updated_id], lazy="selectin"),
    )


def database_url(env: Envs) -> URL:
    """Select the database URL for the current environment.

    Returns
    -------
    URL
        Production PostgreSQL URL or the environment's local SQLite URL.

    """
    # Testing uses an isolated in-memory SQLite database.
    if env.ENV == "testing":
        return make_url("sqlite+aiosqlite:///:memory:")

    # Development keeps data in a local SQLite file.
    if env.ENV == "development":
        return make_url("sqlite+aiosqlite:///./dev.db")

    # Production builds the URL from injected database settings.
    return URL.create(
        "postgresql+asyncpg",
        username=env.DATABASE_USERNAME,
        password=env.DATABASE_PASSWORD,
        host=env.DATABASE_HOST,
        port=env.DATABASE_PORT,
        database=env.DATABASE_NAME,
    )


def create_engine(env: Envs) -> AsyncEngine:
    """Create the async SQLModel engine for the current environment.

    Returns
    -------
    AsyncEngine
        Engine configured for the environment's database, schema, and TLS settings.

    """
    # Hide bound values in SQL logging and database exceptions, including runtime credentials.
    dburl = database_url(env)
    engine_kwargs: dict[str, object] = {"hide_parameters": True}

    # Retain one idle connection and configure health checks only for the production database.
    if env.ENV == "production":
        engine_kwargs["pool_size"] = 1
        engine_kwargs["pool_pre_ping"] = True
        engine_kwargs["pool_recycle"] = 20
        engine_kwargs["pool_use_lifo"] = True

        # Verify the Platform CA and configure UTC PostgreSQL sessions.
        engine_kwargs["connect_args"] = {
            "server_settings": {"timezone": "UTC", "search_path": f'"{env.DATABASE_SCHEMA}"'},
            "ssl": ssl.create_default_context(cadata=env.DATABASE_CERTIFICATE),
        }

    return create_async_engine(dburl, **engine_kwargs)


class Database:
    """Own one Solution's lazy database engine and sessions."""

    def __init__(self, env: Envs) -> None:
        """Store the Solution environment without opening a connection."""
        self._env = env
        self._engine: AsyncEngine | None = None
        self._initialization_lock = asyncio.Lock()

    async def _get_engine(self) -> AsyncEngine:
        """Initialize and return the Solution database engine.

        Returns
        -------
        AsyncEngine
            Shared engine after its required initialization has completed.

        """
        # Initialize the engine once when concurrent requests arrive before startup completes.
        if self._engine is not None:
            return self._engine

        async with self._initialization_lock:
            if self._engine is not None:
                return self._engine

            engine = create_engine(self._env)

            # Testing creates its schema and default identity; other environments use migrations.
            if self._env.ENV == "testing":
                try:
                    # Schema setup and local-user seeding commit together.
                    async with engine.begin() as conn:
                        await conn.run_sync(SQLModel.metadata.create_all)

                        # Keep the isolated test client's default identity available.
                        users = SQLModel.metadata.tables["users"]
                        await conn.execute(
                            users.insert().values(
                                id=LOCAL_USER_ID,
                                name="Testing user",
                                email="local@example.com",
                                avatar="",
                                updated_at=datetime.now(UTC),
                            ),
                        )

                # Failed or cancelled initialization must dispose the unpublished engine.
                except BaseException:
                    await engine.dispose()
                    raise

            # Publish the engine only after initialization succeeds.
            self._engine = engine
            return engine

    async def open_session(self) -> AsyncSession:
        """Create a session owned by the caller.

        Returns
        -------
        AsyncSession
            A session bound to the initialized Solution engine.

        """
        engine = await self._get_engine()
        return AsyncSession(engine, expire_on_commit=False)

    @asynccontextmanager
    async def session(self) -> AsyncGenerator[AsyncSession, None]:
        """Yield one Solution-owned database session.

        Yields
        ------
        AsyncSession
            Session bound to the initialized Solution engine and closed on exit.

        """
        session = await self.open_session()
        async with session as database_session:
            yield database_session

    async def dispose(self) -> None:
        """Release the Solution database engine during shutdown."""
        # Detach state before disposal so a later startup can initialize a new engine.
        async with self._initialization_lock:
            engine = self._engine
            self._engine = None

        if engine is not None:
            await engine.dispose()

    async def sync_user(self, user: User) -> None:
        """Persist a verified profile independently of the request's business transaction."""
        # Upserts serialize concurrent first requests and ignore equal or older profile snapshots.
        engine = await self._get_engine()
        users = SQLModel.metadata.tables["users"]
        profile = user.model_dump()
        statement = postgresql.insert(users) if engine.dialect.name == "postgresql" else sqlite.insert(users)
        statement = statement.values(profile)
        async with engine.begin() as connection:
            await connection.execute(
                statement.on_conflict_do_update(
                    index_elements=[users.c.id],
                    set_={name: statement.excluded[name] for name in profile if name != "id"},
                    # Older assertions must not overwrite a newer local profile.
                    where=users.c.updated_at < statement.excluded.updated_at,
                ),
            )


# Register audit listeners after Audit is fully defined.
audit.install_listener(Audit)
