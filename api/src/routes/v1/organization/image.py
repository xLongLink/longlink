from src import auth
from fastapi import APIRouter
from src.operations import registries
from src.models.types import Image
from src.models.metadata import LongLinkMetadata

router = APIRouter()


@router.get("/organizations/{organization_id}/image", response_model=LongLinkMetadata)
async def inspect_image(session: auth.Session, image: Image, membership: auth.OrganizationMember) -> LongLinkMetadata:
    """Inspect a container image and return its LongLink metadata.

    Returns:
        The inspected image's immutable LongLink metadata.

    """
    # Release the authorization transaction before registry I/O.
    await session.commit()

    # Select matching credentials automatically while keeping this response metadata-only.
    metadata, _ = await registries.inspect(membership.organization_id, image)
    return metadata
