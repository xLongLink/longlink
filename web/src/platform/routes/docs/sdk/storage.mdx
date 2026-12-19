---
description: Store and manage files in a LongLink project.
updated: '2026-10-06'
---

Use `ctx.storage` to read and write files asynchronously through a normalized [fsspec](https://github.com/fsspec/filesystem_spec) filesystem. Production uses [s3fs](https://github.com/fsspec/s3fs) with native async S3 I/O through aiobotocore. Synchronous local and memory filesystems are adapted internally, using worker threads rather than blocking async routes.

**Why?**

The interface stays the same in every environment: in-memory storage for isolated tests, local files during development for easy inspection, and an S3 storage space when deployed on the LongLink platform.

## Example

```python
from longlink import Context

async def write_report(ctx: Context) -> None:
    await ctx.storage.write("reports/example.txt", b"hello")
```

`write(path, bytes)` creates parent directories automatically. Use `await ctx.storage.exists(path)` to check for a file and `await ctx.storage.remove(path)` to delete it. Removing a missing file is safe. `open(path)` returns a read-only binary file context.

## Previews and downloads

Yield file chunks from a route with `response_class=StreamingResponse`. Set the content type for previews; the frontend decides whether to preview or download the same URL. A request-scoped dependency opens the file before streaming starts and closes it when the response finishes. Missing stored files automatically return HTTP 404 without exposing storage paths.

```python
from collections.abc import AsyncIterator
from typing import Annotated
from fastapi import Depends
from fastapi.responses import StreamingResponse
from longlink import APIRouter, Context, storage

router = APIRouter()


class PDFStreamingResponse(StreamingResponse):
    media_type = "application/pdf"

async def report_file(ctx: Context) -> AsyncIterator[storage.File]:
    """Open the report before sending response headers."""

    # Check the caller's access before opening the report.
    async with ctx.storage.open("reports/latest.pdf") as stored_file:
        yield stored_file


@router.get("/reports/latest", response_class=PDFStreamingResponse)
async def report(
    stored_file: Annotated[storage.File, Depends(report_file)],
) -> AsyncIterator[bytes]:
    """Stream bounded chunks without blocking the event loop."""

    while chunk := await stored_file.read(1024 * 1024):
        yield chunk
```

Use `FileViewer` for inline file previews, or `Link` with an `onClick` callback calling `download` to save the file. No backend download headers or separate endpoint are required.

```jsx
<Box height={384}>
  <FileViewer src="/reports/latest" title="report.pdf" />
</Box>
<Link onClick={() => download("/reports/latest", "report.pdf")}>Download report</Link>
```
