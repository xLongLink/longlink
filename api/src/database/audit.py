from uuid import UUID
from datetime import UTC, datetime
from contextlib import contextmanager
from contextvars import ContextVar
from sqlalchemy.orm import Session
from collections.abc import Generator
from src.database.models.base import AuditTable

current_actor: ContextVar[UUID | None] = ContextVar("current_actor", default=None)


@contextmanager
def actor(user_id: UUID | None) -> Generator[None]:
    """Bind attribution to the current request."""
    token = current_actor.set(user_id)
    try:
        yield
    finally:
        current_actor.reset(token)


def apply_audit_fields(session: Session, _flush_context: object, _instances: object) -> None:
    """Attribute new, modified and soft-deleted Platform rows."""
    now = datetime.now(UTC)
    user_id = current_actor.get()
    for row in session.new:
        if isinstance(row, AuditTable):
            row.created_at = row.created_at or now
            row.updated_at = row.updated_at or now
            row.created_id = row.created_id or user_id
            row.updated_id = row.updated_id or user_id

    for row in session.dirty:
        if not isinstance(row, AuditTable) or not session.is_modified(row, include_collections=False):
            continue
        row.updated_at = now
        row.updated_id = user_id
        if row.deleted_at is not None and row.deleted_id is None:
            row.deleted_id = user_id
