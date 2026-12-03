import asyncio
from pwdlib import PasswordHash

_password_hash = PasswordHash.recommended()


async def hash_password(password: str) -> str:
    """Hash a password without blocking the event loop."""

    return await asyncio.to_thread(_password_hash.hash, password)


async def verify_password(password: str, hashed_password: str) -> bool:
    """Verify a password without blocking the event loop."""

    return await asyncio.to_thread(_password_hash.verify, password, hashed_password)
