from uuid import UUID
from typing import Protocol, cast
from datetime import UTC, datetime
from contextlib import contextmanager
from sqlalchemy import event
from contextvars import ContextVar
from sqlalchemy.orm import Session as SyncSession
from collections.abc import Generator

current_actor: ContextVar[UUID | None] = ContextVar("current_actor", default=None)


class AuditRecord(Protocol):
    """Describe mutable audit fields supplied by an application model base."""

    created_at: datetime | None
    updated_at: datetime | None
    created_id: UUID | None
    updated_id: UUID | None


class SoftDeleteRecord(Protocol):
    """Describe optional deletion fields supplied by soft-delete models."""

    deleted_at: datetime | None
    deleted_id: UUID | None


@contextmanager
def actor(user_id: UUID | None) -> Generator[None]:
    """Bind one authenticated user or anonymous request to the current audit scope."""
    token = current_actor.set(user_id)
    try:
        yield
    finally:
        current_actor.reset(token)


def _initialize(record: AuditRecord, now: datetime, user_id: UUID | None) -> None:
    """Fill missing creation metadata without replacing explicit attribution."""
    if record.created_at is None:
        record.created_at = now
    if record.updated_at is None:
        record.updated_at = now
    if record.created_id is None:
        record.created_id = user_id
    if record.updated_id is None:
        record.updated_id = user_id


def _update(record: AuditRecord, now: datetime, user_id: UUID | None) -> None:
    """Refresh modification metadata and attribute application-owned soft deletes."""
    record.updated_at = now
    record.updated_id = user_id
    if getattr(record, "deleted_at", None) is not None:
        deleted_record = cast("SoftDeleteRecord", record)
        if deleted_record.deleted_id is None:
            deleted_record.deleted_id = user_id


def install_listener(audit_type: type[object]) -> None:
    """Register audit attribution for one application's ORM session and model bases."""

    @event.listens_for(SyncSession, "before_flush")
    def apply_audit_fields(session: SyncSession, _flush_context: object, _instances: object) -> None:
        """Apply request-scoped audit fields before ORM flushes changes."""
        # Capture one timestamp and actor for every row changed in this flush.
        now = datetime.now(UTC)
        user_id = current_actor.get()

        # Apply audit fields to newly tracked rows.
        for obj in session.new:
            if not isinstance(obj, audit_type):
                continue

            record = cast("AuditRecord", obj)
            _initialize(record, now, user_id)

        # Refresh audit timestamps for modified tracked rows.
        for obj in session.dirty:
            if not isinstance(obj, audit_type) or not session.is_modified(obj, include_collections=False):
                continue

            record = cast("AuditRecord", obj)
            _update(record, now, user_id)
