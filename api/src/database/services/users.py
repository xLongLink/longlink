import secrets
from typing import TYPE_CHECKING, cast
from datetime import UTC, datetime
from sqlmodel import col
from src.utils import oauth, passwords
from sqlalchemy import or_, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import load_only
from collections.abc import Sequence
from src.environments import env
from src.models.types import Email
from src.database.types import attr
from src.models.pagination import Pagination
from sqlalchemy.ext.asyncio import AsyncSession
from src.database.models.users import User

if TYPE_CHECKING:
    from sqlalchemy.engine import CursorResult


async def fetch(session: AsyncSession, pagination: Pagination, search: str = "") -> tuple[Sequence[User], int]:
    """Return one newest-first page of Platform users for administrators.

    Returns:
        The requested users and total matching count.

    """
    # Match literal text without changing visibility of tombstoned users.
    query = select(User)
    if search:
        query = query.where(or_(col(User.name).icontains(search, autoescape=True), col(User.email).icontains(search, autoescape=True)))

    # Preserve the existing administrator list visibility, including tombstoned users.
    statement = (
        query.options(
            load_only(attr(User.id), attr(User.name), attr(User.email), attr(User.avatar), attr(User.administrator), attr(User.created_at)),
        )
        .order_by(col(User.created_at).desc(), col(User.id).desc())
        .offset(pagination.offset)
        .limit(pagination.page_size)
    )
    result = await session.scalars(statement)

    # Count matches before pagination using the same visibility and search filters.
    count_result = await session.execute(query.with_only_columns(func.count(), maintain_column_froms=True))
    return result.all(), count_result.scalar_one()


async def email_taken(session: AsyncSession, email: Email) -> bool:
    """Check whether an email is already reserved.

    Returns:
        True for both active and soft-deleted accounts.

    """
    user_id = await session.scalar(select(col(User.id)).where(col(User.email) == email))
    return user_id is not None


async def by_email(session: AsyncSession, email: Email) -> User | None:
    """Return one user by email, including soft-deleted accounts.

    Returns:
        The matching user, or None if no account has that email.

    """
    # Account-existence checks must include deleted rows because email addresses remain unique.
    return await session.scalar(select(User).where(col(User.email) == email))


async def by_oauth_identity(session: AsyncSession, provider: oauth.OAuthProvider, subject: str) -> User | None:
    """Return one user by a stable external OAuth provider identity.

    Returns:
        The linked user, or None if the provider identity is unknown.

    """
    # Provider subjects remain stable when an account's primary email address changes.
    identity_column = col(User.google_id) if provider == "google" else col(User.github_id)
    return await session.scalar(select(User).where(identity_column == subject))


async def resolve_oauth_user(session: AsyncSession, provider: oauth.OAuthProvider, identity: oauth.OAuthIdentity) -> User | None:
    """Resolve or link one verified provider identity without committing.

    Returns:
        The resolved user, or None if the identity conflicts or resolves to an inactive account.

    """
    # Resolve a stable provider identity before safely linking verified email ownership.
    user = await by_oauth_identity(session, provider, identity.subject)
    if user is not None:
        if getattr(user, f"{provider}_id") != identity.subject:
            return None

        # Older administrator handovers could leave the previous owner linked.
        if user.administrator and user.email != identity.email:
            return None
    if user is None:
        user = await by_email(session, identity.email)

        # A database collation can match distinct canonical mailboxes.
        if user is not None and user.email != identity.email:
            return None
        if user is None:
            user = await register(session, identity.name, identity.email, secrets.token_urlsafe(48), identity.avatar)

        # Persist the provider subject only after resolving the local account.
        if provider == "google":
            user.google_id = identity.subject
        else:
            user.github_id = identity.subject

    # Deleted accounts remain inaccessible even if their provider identity is still valid.
    if user.deleted_at is not None:
        return None
    return user


async def register(session: AsyncSession, name: str, email: str, password: str, avatar: str = "") -> User:
    """Add one user and assign its database-generated state without committing.

    Returns:
        The inserted user with database-generated fields refreshed.

    """
    # Keep expensive credential hashing outside the request event loop.
    hashed_password = await passwords.hash_password(password)
    user = User(name=name, email=email, avatar=avatar, password=hashed_password)

    # Flush so callers can handle uniqueness errors within their existing transaction.
    session.add(user)
    await session.flush()
    return user


async def replace_password(session: AsyncSession, user: User, password: str) -> bool:
    """Replace an active user's password only while its validated credential snapshot remains current, without committing.

    Returns:
        Whether the active account still matched the credential snapshot and was updated.

    """
    # Keep expensive credential hashing outside the request event loop.
    hashed_password = await passwords.hash_password(password)

    # Consume proof atomically and preserve audit fields that bulk updates do not populate.
    result = cast(
        "CursorResult[tuple[object, ...]]",
        await session.execute(
            update(User)
            .where(col(User.id) == user.id, col(User.password) == user.password, col(User.deleted_at).is_(None))
            .values(password=hashed_password, updated_at=datetime.now(UTC), updated_id=user.id)
            .execution_options(synchronize_session=False),
        ),
    )
    return result.rowcount == 1


async def ensure_administrator(session: AsyncSession) -> None:
    """Reconcile the configured account as the sole Platform administrator.

    Raises:
        IntegrityError: If account reconciliation fails for a reason other than a concurrent account insertion.

    """
    # Keep provider identities and memberships attached to their original accounts.
    statement = select(User).where(col(User.email) == env.ADMIN_EMAIL).with_for_update()
    user = await session.scalar(select(User).where(col(User.administrator).is_(True)).with_for_update())
    if user is None or user.email != env.ADMIN_EMAIL:
        if user is not None:
            user.administrator = False
            user.password = await passwords.hash_password(secrets.token_urlsafe(48))
        user = await session.scalar(statement)

    if user is None:
        hashed_password = await passwords.hash_password(env.ADMIN_PASSWORD)
        user = User(name="Administrator", email=env.ADMIN_EMAIL, password=hashed_password, administrator=True)

        # Concurrent Platform startup may create the configured administrator first.
        try:
            async with session.begin_nested():
                session.add(user)
        except IntegrityError:
            user = await session.scalar(statement)

            # Re-raise unexpected uniqueness failures instead of hiding a missing administrator.
            if user is None:
                raise
        else:
            return

    # Fail closed if the database matched a different canonical mailbox.
    if user.email != env.ADMIN_EMAIL:
        return

    # Reconcile the configured account, including one created concurrently by another replica.
    if not await passwords.verify_password(env.ADMIN_PASSWORD, user.password):
        user.password = await passwords.hash_password(env.ADMIN_PASSWORD)
    user.name = "Administrator"
    user.administrator = True
    user.deleted_at = None
