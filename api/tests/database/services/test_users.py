import pytest
import threading
from pwdlib import PasswordHash
from datetime import UTC, datetime
from sqlmodel import col
from src.utils import passwords
from sqlalchemy import select
from src.environments import env
from src.database.session import session_scope
from src.database.services import users as user_service
from src.models.pagination import Pagination
from src.database.models.users import User

pytestmark = pytest.mark.usefixtures("reset_db")


async def test_replace_password_preserves_snapshot_and_caller_transaction(users: tuple[User, User, User]) -> None:
    """Flush pending changes without mutating credential proof or committing the password replacement."""
    # Arrange
    original = users[1]
    async with session_scope() as session:
        user = await session.get(User, original.id)
        assert user is not None
        user.name = "Pending rename"

        # Act
        replaced = await user_service.replace_password(session, user, "replacement-password")
        repeated = await user_service.replace_password(session, user, "replayed-password")
        result = await session.execute(
            select(col(User.password), col(User.name), col(User.updated_at), col(User.updated_id)).where(col(User.id) == user.id),
        )
        persisted = result.one()

        # Assert
        assert replaced
        assert not repeated
        assert user.password == original.password
        assert await passwords.verify_password("replacement-password", persisted.password)
        assert persisted.name == "Pending rename"
        assert persisted.updated_id == original.id
        assert persisted.updated_at.replace(tzinfo=UTC) > original.updated_at.replace(tzinfo=UTC)
        await session.rollback()

    # Assert rollback discards both password replacement and pending metadata.
    async with session_scope() as session:
        unchanged = await session.get(User, original.id)
        assert unchanged is not None
        assert unchanged.password == original.password
        assert unchanged.name == original.name


async def test_replace_password_rejects_pending_account_deletion(users: tuple[User, User, User]) -> None:
    """Flush a pending deletion before checking whether password proof can still be consumed."""
    # Arrange
    original = users[1]
    async with session_scope() as session:
        user = await session.get(User, original.id)
        assert user is not None
        user.deleted_at = datetime.now(UTC)

        # Act
        replaced = await user_service.replace_password(session, user, "replacement-password")
        await session.commit()

    # Assert
    async with session_scope() as session:
        deleted = await session.get(User, original.id)
        assert deleted is not None
        assert not replaced
        assert deleted.deleted_at is not None
        assert deleted.password == original.password


async def test_ensure_administrator_creates_absent_configured_user() -> None:
    """Create the configured administrator and preserve its ID and credential hash on repeated reconciliation."""
    # Act
    async with session_scope() as session:
        await user_service.ensure_administrator(session)
        await session.commit()

    # Assert
    async with session_scope() as session:
        result = await session.scalars(select(User).where(col(User.administrator).is_(True)))
        administrator = result.one()
    assert administrator.name == "Administrator"
    assert administrator.email == env.ADMIN_EMAIL
    assert await passwords.verify_password(env.ADMIN_PASSWORD, administrator.password)
    assert administrator.deleted_at is None

    # Arrange
    administrator_id = administrator.id
    administrator_password = administrator.password

    # Act
    async with session_scope() as session:
        await user_service.ensure_administrator(session)
        await session.commit()

    # Assert
    async with session_scope() as session:
        result = await session.scalars(select(User).where(col(User.administrator).is_(True)))
        persisted_administrator = result.one()
    assert persisted_administrator.id == administrator_id
    assert persisted_administrator.password == administrator_password


async def test_ensure_administrator_restores_soft_deleted_configured_user(password_hash: str) -> None:
    """Restore the configured administrator when its account is soft-deleted."""
    # Arrange
    async with session_scope() as session:
        deleted_user = User(name="Deleted Administrator", email=env.ADMIN_EMAIL, password=password_hash, deleted_at=datetime.now(UTC))
        session.add(deleted_user)
        await session.commit()
        deleted_user_id = deleted_user.id

    # Act
    async with session_scope() as session:
        await user_service.ensure_administrator(session)
        await session.commit()

    # Assert
    async with session_scope() as session:
        restored_user = await session.get(User, deleted_user_id)
    assert restored_user is not None
    assert restored_user.name == "Administrator"
    assert restored_user.email == env.ADMIN_EMAIL
    assert restored_user.administrator is True
    assert restored_user.deleted_at is None


async def test_ensure_administrator_replaces_stale_configured_password() -> None:
    """Replace a configured administrator password that no longer matches settings."""
    # Arrange
    stale_password = await passwords.hash_password("stale-password")
    async with session_scope() as session:
        administrator = User(name="Administrator", email=env.ADMIN_EMAIL, password=stale_password, administrator=True)
        session.add(administrator)
        await session.commit()
        administrator_id = administrator.id

    # Act
    async with session_scope() as session:
        await user_service.ensure_administrator(session)
        await session.commit()

    # Assert
    async with session_scope() as session:
        persisted_administrator = await session.get(User, administrator_id)
    assert persisted_administrator is not None
    assert persisted_administrator.password != stale_password
    assert await passwords.verify_password(env.ADMIN_PASSWORD, persisted_administrator.password)


async def test_user_service_retains_deleted_accounts_in_email_lookups_and_administrator_lists(users: tuple[User, User, User]) -> None:
    """Retain deleted accounts in email lookups and administrator lists."""
    # Arrange
    _administrator, _active_user, deleted_user = users
    async with session_scope() as session:
        deleted_row = await session.get(User, deleted_user.id)
        assert deleted_row is not None
        deleted_row.deleted_at = datetime.now(UTC)
        await session.commit()

    # Act
    async with session_scope() as session:
        by_email = await user_service.by_email(session, deleted_user.email)
        page, total = await user_service.fetch(session, Pagination(page_size=3))

    # Assert
    assert by_email is not None
    assert by_email.id == deleted_user.id
    assert sorted(user.id for user in page) == sorted(user.id for user in users)
    assert total == len(users)


async def test_administrator_handover_keeps_provider_links_on_demoted_account(password_hash: str) -> None:
    """Transfer platform authority while keeping prior provider identities with their owner."""
    # Arrange
    async with session_scope() as session:
        former = User(
            email="former@example.com",
            password=password_hash,
            administrator=True,
            google_id="google-old",
            github_id="github-old",
        )
        incoming = User(email=env.ADMIN_EMAIL, password=password_hash)
        session.add_all([former, incoming])
        await session.commit()

    # Act
    async with session_scope() as session:
        await user_service.ensure_administrator(session)
        await session.commit()

    # Assert
    async with session_scope() as session:
        google = await user_service.by_oauth_identity(session, "google", "google-old")
        github = await user_service.by_oauth_identity(session, "github", "github-old")
        replacement = await session.get(User, incoming.id)
        assert google is not None
        assert github is google
        assert google.id == former.id
        assert not google.administrator
        assert google.password != password_hash
        assert replacement is not None
        assert replacement.administrator
        assert replacement.google_id is None
        assert replacement.github_id is None


@pytest.mark.parametrize("handover", [False, True], ids=["create", "handover"])
async def test_administrator_password_work_runs_outside_event_loop(monkeypatch: pytest.MonkeyPatch, *, handover: bool) -> None:
    """Keep administrator creation, password rotation, and verification off the event-loop thread."""
    # Arrange
    event_loop_thread = threading.get_ident()
    operations: list[tuple[str, int]] = []
    stale_hash = "stale-credential"
    retired_hash = "retired-credential"
    configured_hash = "configured-credential"

    def hash_password(_self: PasswordHash, password: str) -> str:
        """Record the hashing thread at the credential-library boundary.

        Returns:
            The configured administrator hash or retired-account hash according to the supplied password.

        """
        operations.append(("hash", threading.get_ident()))
        return configured_hash if password == env.ADMIN_PASSWORD else retired_hash

    def verify_password(_self: PasswordHash, _password: str | bytes, _hashed_password: str | bytes) -> bool:
        """Record the verification thread and reject the stale credential.

        Returns:
            False to represent a stale password hash.

        """
        operations.append(("verify", threading.get_ident()))
        return False

    monkeypatch.setattr(PasswordHash, "hash", hash_password)
    monkeypatch.setattr(PasswordHash, "verify", verify_password)
    if handover:
        async with session_scope() as session:
            former = User(email="former@example.com", password=stale_hash, administrator=True)
            incoming = User(email=env.ADMIN_EMAIL, password=stale_hash)
            session.add_all([former, incoming])
            await session.commit()

    # Act
    async with session_scope() as session:
        await user_service.ensure_administrator(session)
        await session.commit()

    # Assert
    assert {operation for operation, _thread in operations} == ({"hash", "verify"} if handover else {"hash"})
    assert all(thread != event_loop_thread for _operation, thread in operations)
    async with session_scope() as session:
        administrator = await user_service.by_email(session, env.ADMIN_EMAIL)
        assert administrator is not None
        assert administrator.administrator
        assert administrator.password == configured_hash
        if handover:
            retired = await user_service.by_email(session, "former@example.com")
            assert retired is not None
            assert not retired.administrator
            assert retired.password == retired_hash
