import pytest
from sqlalchemy import text
from src.database import session
from sqlalchemy.engine import URL
from sqlalchemy.ext.asyncio import AsyncEngine


async def test_get_session_applies_mysql_engine_options(monkeypatch: pytest.MonkeyPatch) -> None:
    """Apply transaction and pooling options to the MySQL database driver."""
    # Arrange
    captured: dict[str, dict[str, object]] = {}
    real_create_async_engine = session.create_async_engine

    def create_async_engine(url: str | URL, **kwargs: object) -> AsyncEngine:
        """Capture engine construction without opening a database connection.

        Returns:
            The real lazily connecting async engine.

        """
        captured["kwargs"] = kwargs
        return real_create_async_engine(url, **kwargs)

    monkeypatch.setattr(session.env, "DATABASE_URL", "mysql+aiomysql://control:secret@db:3306/longlink")
    await session.dispose_engine()
    monkeypatch.setattr(session, "create_async_engine", create_async_engine)

    # Act
    result = session.get_session()

    # Assert
    engine = result.kw["bind"]
    assert isinstance(engine, AsyncEngine)
    try:
        kwargs = captured["kwargs"]
        assert kwargs["hide_parameters"] is True
        assert kwargs["isolation_level"] == "READ COMMITTED"
        assert kwargs["pool_use_lifo"] is True
    finally:
        await session.dispose_engine()


async def test_sqlite_sessions_enforce_foreign_keys_and_reuse_factory(monkeypatch: pytest.MonkeyPatch) -> None:
    """Apply production-like referential integrity to local SQLite sessions."""
    # Arrange
    monkeypatch.setattr(session.env, "DATABASE_URL", "sqlite+aiosqlite:///:memory:")
    await session.dispose_engine()

    # Act
    try:
        factory = session.get_session()
        async with session.session_scope() as database:
            enabled = await database.scalar(text("PRAGMA foreign_keys"))

        # Assert
        assert enabled == 1
        assert session.get_session() is factory
    finally:
        await session.dispose_engine()

    try:
        replacement = session.get_session()
        assert replacement is not factory
        async with session.session_scope() as database:
            assert await database.scalar(text("PRAGMA foreign_keys")) == 1
    finally:
        await session.dispose_engine()


async def test_dispose_engine_without_initialization_does_not_create_an_engine(monkeypatch: pytest.MonkeyPatch) -> None:
    """Keep shutdown lazy when no database work has started."""
    # Arrange
    await session.dispose_engine()

    def unexpected_engine(*_args: object, **_kwargs: object) -> AsyncEngine:
        """Reject database initialization during shutdown.

        Raises:
            AssertionError: If shutdown creates an engine.

        """
        msg = "shutdown initialized the database"
        raise AssertionError(msg)

    monkeypatch.setattr(session, "create_async_engine", unexpected_engine)

    # Act and assert
    await session.dispose_engine()
