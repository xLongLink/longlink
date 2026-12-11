from src import auth
from typing import Annotated
from fastapi import Query, APIRouter
from pydantic import BaseModel
from src.operations import registries
from src.models.types import ValidatedImage
from src.models.metadata import LongLinkMetadata

router = APIRouter()


class ImageQuery(BaseModel):
    """Validate the image reference supplied in the query string."""

    image: ValidatedImage


@router.get("/image")
async def inspect_image(
    session: auth.Session,
    query: Annotated[ImageQuery, Query()],
    membership: auth.OrganizationMember,
) -> LongLinkMetadata:
    """Inspect a container image and return its LongLink metadata.

    Returns:
        The inspected image's immutable LongLink metadata.

    """
    # Release the authorization transaction before registry I/O.
    await session.commit()

    # Select matching credentials automatically while keeping this response metadata-only.
    metadata, _ = await registries.inspect(membership.organization_id, query.image)
    return metadata
