import json
from typing import cast
from pydantic import JsonValue
from sqlalchemy import Text
from sqlalchemy.orm import InstrumentedAttribute
from sqlalchemy.engine import Dialect
from sqlalchemy_utils.types.encrypted.encrypted_type import StringEncryptedType


def attr[T](value: T) -> InstrumentedAttribute[T]:
    """Expose a SQLModel class field or relationship as an ORM attribute.

    Returns:
        The same field typed as a SQLAlchemy instrumented attribute.

    """
    # SQLModel class attributes are ORM descriptors despite their value annotations.
    return cast("InstrumentedAttribute[T]", value)


class EncryptedType(StringEncryptedType):
    """Encrypt JSON-compatible Platform credentials in a text column."""

    impl = Text
    cache_ok = True

    def __init__(self, key: str) -> None:
        """Configure credential encryption with the supplied Platform key."""
        super().__init__(Text, key)

    def process_bind_param(self, value: JsonValue, dialect: Dialect) -> str | None:
        """Serialize JSON before encryption independently of the database dialect.

        Returns:
            The encrypted JSON string, or None for an absent value.

        """
        # Encrypted text cannot delegate JSON encoding to a native PostgreSQL column.
        return super().process_bind_param(json.dumps(value) if value is not None else None, dialect)

    def process_result_value(self, value: str | None, dialect: Dialect) -> JsonValue:
        """Decode decrypted JSON identically on PostgreSQL and SQLite.

        Returns:
            The decoded JSON value, or None for an absent encrypted value.

        Raises:
            TypeError: If decryption produces a non-string value.

        """
        # Require serialized JSON text before decoding credentials.
        decrypted = super().process_result_value(value, dialect)
        if decrypted is None:
            return None
        if not isinstance(decrypted, str):
            msg = "Decrypted credentials must be JSON text"
            raise TypeError(msg)

        return json.loads(decrypted)
