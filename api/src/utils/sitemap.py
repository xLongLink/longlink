import gzip
import asyncio
from collections.abc import Iterable, AsyncIterable
from xml.sax.saxutils import escape

MAX_ENTRIES = 50_000
MAX_BYTES = 52_428_800
MAX_URL_LENGTH = 2047
HEADER = b'<?xml version="1.0" encoding="UTF-8"?>\n'
NAMESPACE = b'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"'
START = HEADER + b"<urlset " + NAMESPACE + b">\n"
END = b"</urlset>\n"


async def compress(urls: AsyncIterable[str]) -> bytes:
    """Encode one bounded sitemap, allowing for inserts since the index was read.

    Returns:
        Gzip-compressed XML, or empty bytes for an empty range.

    """
    data = bytearray(START)
    async for url in urls:
        if len(url) > MAX_URL_LENGTH:
            continue
        entry = f"<url><loc>{escape(url)}</loc></url>\n".encode()
        if len(data) + len(entry) + len(END) > MAX_BYTES:
            break
        data.extend(entry)
    if len(data) == len(START):
        return b""
    data.extend(END)
    return await asyncio.to_thread(gzip.compress, data, compresslevel=6, mtime=0)


def index(urls: Iterable[str]) -> bytes:
    """Build a sitemap index from absolute file URLs.

    Returns:
        UTF-8 sitemap index XML.

    Raises:
        ValueError: The index exceeds a protocol limit.

    """
    data = bytearray(HEADER + b"<sitemapindex " + NAMESPACE + b">\n")
    end = b"</sitemapindex>\n"
    for count, url in enumerate(urls, 1):
        data.extend(f"<sitemap><loc>{escape(url)}</loc></sitemap>\n".encode())
        if count > MAX_ENTRIES or len(data) + len(end) > MAX_BYTES:
            msg = "Sitemap index exceeds the protocol limits"
            raise ValueError(msg)
    data.extend(end)
    return bytes(data)
