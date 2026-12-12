from typing import Annotated
from fastapi import Depends
from contextlib import AsyncExitStack
from collections.abc import AsyncGenerator


async def request_scope() -> AsyncGenerator[AsyncExitStack]:
    """Release request resources after FastAPI finishes sending the response.

    Yields:
        The shared stack for request-scoped resources.

    """
    stack = AsyncExitStack()
    try:
        yield stack
    finally:
        await stack.aclose()


RequestScope = Annotated[AsyncExitStack, Depends(request_scope, scope="request")]
