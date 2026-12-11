from src import auth
from uuid import UUID
from fastapi import Response, APIRouter, HTTPException
from src.utils import sitemap
from contextlib import aclosing
from urllib.parse import quote
from src.environments import env
from src.database.services import companies

router = APIRouter(include_in_schema=False)
CACHE = {"Cache-Control": "public, max-age=3600"}
# Leave room for new records and percent-encoded URLs up to the protocol limit.
RANGE_SIZE = 20_000


@router.api_route("/sitemap.xml", methods=["GET", "HEAD"])
async def index(session: auth.Session) -> Response:
    """Discover the current company ranges alongside the static pages.

    Returns:
        The sitemap index for the configured public origin.

    """
    locations = [f"{env.PUBLIC_URL}/sitemap-pages.xml"]
    async for start, end in companies.sitemap_ranges(session, RANGE_SIZE):
        locations.append(f"{env.PUBLIC_URL}/sitemap-companies-{start.hex}-{end.hex}.xml.gz")
    return Response(sitemap.index(locations), media_type="application/xml", headers=CACHE)


@router.api_route("/sitemap-companies-{start:uuid}-{end:uuid}.xml.gz", methods=["GET", "HEAD"])
async def profiles(start: UUID, end: UUID, session: auth.Session) -> Response:
    """Generate one company sitemap on demand.

    Returns:
        Gzip-compressed canonical company URLs.

    Raises:
        HTTPException: No public profiles remain in this range.

    """
    async with aclosing(companies.slugs(session, start, end, sitemap.MAX_ENTRIES)) as slugs:
        urls = (
            f"{env.PUBLIC_URL}/ch/{quote(slug, safe='')}"
            async for slug in slugs
            if slug not in {"", ".", ".."} and "/" not in slug and "\\" not in slug
        )
        content = await sitemap.compress(urls)
    if not content:
        raise HTTPException(status_code=404, detail="Sitemap not found")
    return Response(content, media_type="application/gzip", headers=CACHE)
