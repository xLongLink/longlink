import json
import httpx2
import asyncio
import pydantic_core
from fastapi import HTTPException
from pydantic import TypeAdapter
from collections.abc import Mapping
from src.models.types import IMAGE_DIGEST_PATTERN, Image
from src.models.metadata import LongLinkMetadata
from src.database.models.registries import RegistryConnection

LABELS_ADAPTER = TypeAdapter(dict[str, str])
MANIFEST_ACCEPT = (
    "application/vnd.docker.distribution.manifest.v2+json, application/vnd.oci.image.manifest.v1+json, "
    "application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.oci.image.index.v1+json"
)
GHCR_ORIGIN = "https://ghcr.io"
LOCAL_ORIGIN = "http://localhost:15000"


def missing_envs(metadata: LongLinkMetadata, envs: Mapping[str, str]) -> list[str]:
    """Return sorted image-required environment names missing from submitted values.

    Returns:
        Required variable names that are platform-reserved or lack a nonblank supplied value.

    """
    # Platform-reserved requirements cannot be supplied by users and remain unsatisfied.
    return sorted(
        item.name
        for item in metadata.environments
        if item.required and (item.name.startswith("LONGLINK_") or not envs.get(item.name, "").strip())
    )


async def registry_json(
    client: httpx2.AsyncClient,
    url: str,
    *,
    headers: Mapping[str, str] | None = None,
    params: Mapping[str, str] | None = None,
    auth: httpx2.BasicAuth | None = None,
) -> tuple[object, httpx2.Headers] | None:
    """Fetch a successful, bounded JSON registry response with its headers.

    Returns:
        The decoded payload and response headers, or None for an unsupported, unsuccessful, or invalid response.

    """
    async with client.stream("GET", url, headers=headers, params=params, auth=auth, follow_redirects=False) as response:
        payload = await _payload(response)
        return None if payload is None else (payload, response.headers)


async def _ghcr_blob_json(
    client: httpx2.AsyncClient,
    url: str,
    *,
    headers: Mapping[str, str],
) -> tuple[object, httpx2.Headers] | None:
    """Fetch a GHCR configuration blob through at most one trusted CDN redirect.

    Returns:
        The bounded JSON payload and headers, or None for an unavailable or unsafe response.

    """
    # GHCR blobs may redirect only to the fixed GitHub CDN, without the registry token.
    async with client.stream("GET", url, headers=headers, follow_redirects=False) as response:
        if response.status_code in {302, 307}:
            destination = httpx2.URL(response.headers.get("Location", ""))
            if (
                # Redirects must retain the fixed CDN's HTTPS authority.
                destination.scheme == "https"
                and destination.host == "pkg-containers.githubusercontent.com"
                # Only the fixed HTTPS CDN origin may receive a redirected blob request.
                and destination.port in {None, 443}
                and not destination.userinfo
                and not destination.fragment
            ):
                return await registry_json(client, str(destination))
            return None
        payload = await _payload(response)
        return None if payload is None else (payload, response.headers)


async def _payload(response: httpx2.Response) -> object:
    """Validate registry status and decode JSON within the declared and streamed size limit.

    Returns:
        The decoded JSON payload, or None for unsuccessful or oversized responses.

    Raises:
        HTTPException: With status 403 if the registry denies image access.

    """
    if response.status_code in {401, 403}:
        raise HTTPException(status_code=403, detail="Registry denied image access. Check package permissions and registry credentials.")
    if not response.is_success:
        return None
    content_length = response.headers.get("Content-Length")
    if content_length is not None and (not content_length.isdecimal() or int(content_length) > 1024 * 1024):
        return None
    content = bytearray()
    async for chunk in response.aiter_bytes():
        content.extend(chunk)
        if len(content) > 1024 * 1024:
            return None

    return json.loads(content)


async def required_metadata(image: Image, connection: RegistryConnection | None = None) -> LongLinkMetadata:
    """Fetch image metadata or raise the stable missing-image response.

    Returns:
        Validated metadata for the resolved immutable image.

    Raises:
        HTTPException: With status 404 if the image metadata cannot be resolved.

    """
    # Keep registry inspection and transport cleanup within one client lifetime.
    async with httpx2.AsyncClient(follow_redirects=False, timeout=5.0, trust_env=False) as client:
        # Bound the whole lookup as well as individual network reads.
        try:
            async with asyncio.timeout(20):
                result = await inspect(client, image, connection)

        # Unavailable or malformed registry metadata remains an unresolved image.
        except (httpx2.HTTPError, TimeoutError, TypeError, ValueError):
            result = None

    # Require declared metadata before callers mutate durable Solution state.
    if result is None:
        raise HTTPException(status_code=404, detail="Image metadata not found")
    return result


def _platform_digest(children: object) -> str | None:
    """Select the first Linux AMD64 descriptor and validate its digest.

    Returns:
        The selected digest, or None if the index has no valid supported descriptor.

    """
    if not isinstance(children, list):
        return None
    for child in children:
        if not isinstance(child, dict):
            continue
        platform = child.get("platform")
        if isinstance(platform, dict) and platform.get("os") == "linux" and platform.get("architecture") == "amd64":
            digest = child.get("digest")
            return digest if isinstance(digest, str) and IMAGE_DIGEST_PATTERN.fullmatch(digest) else None
    return None


async def inspect(client: httpx2.AsyncClient, image: Image, connection: RegistryConnection | None = None) -> LongLinkMetadata | None:
    """Resolve one manifest or linux/amd64 index child and inspect its configuration.

    Returns:
        The resolved immutable image metadata, or None if the manifest or configuration is unavailable or invalid.

    Raises:
        HTTPException: With status 403 for a disallowed registry or a credential host mismatch.

    """
    # Only the image's supported registry origin may receive requests or credentials.
    base = {"ghcr.io": GHCR_ORIGIN, "localhost:15000": LOCAL_ORIGIN}.get(image.registry)
    if base is None:
        raise HTTPException(status_code=403, detail="Image registry is not allowed")
    if connection is not None and connection.host != image.registry:
        raise HTTPException(status_code=403, detail="Registry connection does not match the image host")

    headers = await _headers(client, image, connection)
    if headers is None:
        return None

    # At most one index and one child manifest may be traversed.
    reference = image.tag_or_digest
    for depth in range(2):
        manifest_result = await _manifest(client, f"{base}/v2/{image.repository}", reference, headers)
        if manifest_result is None:
            return None
        manifest, digest = manifest_result

        children = manifest.get("manifests")

        # Resolve at most one manifest-index level for the selected platform.
        if children is not None:
            if depth != 0:
                return None
            reference = _platform_digest(children)
            if reference is None:
                return None
            continue

        resolved_image = Image(f"{image.registry}/{image.repository}@{digest}")
        return await _metadata(client, resolved_image, f"{base}/v2/{image.repository}", manifest, headers)

    # Keep an explicit fallback for the bounded traversal's return contract.
    return None


async def _headers(client: httpx2.AsyncClient, image: Image, connection: RegistryConnection | None) -> dict[str, str] | None:
    """Exchange GHCR credentials for repository-scoped manifest pull headers.

    Returns:
        Repository-scoped authorization headers, or None if the registry token exchange fails.

    """
    headers = {"Accept": MANIFEST_ACCEPT}
    if image.registry != "ghcr.io":
        return headers
    result = await registry_json(
        client,
        f"{GHCR_ORIGIN}/token",
        params={"service": "ghcr.io", "scope": f"repository:{image.repository}:pull"},
        auth=httpx2.BasicAuth(connection.username, connection.credential) if connection is not None else None,
    )
    if result is None:
        return None
    payload, _ = result
    if not isinstance(payload, dict):
        return None
    token = payload.get("token")
    if not isinstance(token, str) or not token:
        return None
    headers["Authorization"] = f"Bearer {token}"
    return headers


async def _manifest(
    client: httpx2.AsyncClient,
    repository: str,
    reference: str,
    headers: Mapping[str, str],
) -> tuple[dict[str, object], str] | None:
    """Fetch an object manifest bound to its immutable content digest.

    Returns:
        The manifest object and validated digest, or None if either is unavailable or inconsistent.

    """
    result = await registry_json(client, f"{repository}/manifests/{reference}", headers=headers)
    if result is None:
        return None
    manifest, response_headers = result
    if not isinstance(manifest, dict):
        return None
    digest = response_headers.get("Docker-Content-Digest")
    if digest is None:
        digest = reference
    if not IMAGE_DIGEST_PATTERN.fullmatch(digest):
        return None
    if IMAGE_DIGEST_PATTERN.fullmatch(reference) and digest != reference:
        return None
    return manifest, digest


async def _metadata(
    client: httpx2.AsyncClient,
    image: Image,
    repository: str,
    manifest: dict[str, object],
    headers: Mapping[str, str],
) -> LongLinkMetadata | None:
    """Validate image configuration and decode its LongLink labels.

    Returns:
        Parsed LongLink metadata, or None if the configuration or labels are invalid.

    """
    manifest_config = manifest.get("config")
    if not isinstance(manifest_config, dict):
        return None
    config_digest = manifest_config.get("digest")
    if not isinstance(config_digest, str) or not IMAGE_DIGEST_PATTERN.fullmatch(config_digest):
        return None
    fetch = _ghcr_blob_json if image.registry == "ghcr.io" else registry_json
    result = await fetch(client, f"{repository}/blobs/{config_digest}", headers=headers)
    if result is None:
        return None
    config_blob, _ = result
    if (
        not isinstance(config_blob, dict)
        or config_blob.get("os", "linux") != "linux"
        or config_blob.get("architecture", "amd64") != "amd64"
    ):
        return None
    image_config = config_blob.get("config")
    if not isinstance(image_config, dict):
        return None

    raw_labels = image_config.get("Labels")
    labels: dict[str, str] = {} if raw_labels is None else LABELS_ADAPTER.validate_python(raw_labels)
    environments = labels.get("dev.longlink.environments", labels.get("longlink.environments"))
    permissions = labels.get("dev.longlink.permissions")
    return LongLinkMetadata(
        image=image,
        banner=labels.get("dev.longlink.banner"),
        version=labels.get("org.opencontainers.image.version", "").strip() or None,
        description=labels.get("org.opencontainers.image.description"),
        environments=pydantic_core.from_json(environments) if environments is not None else [],
        permissions=pydantic_core.from_json(permissions) if permissions is not None else None,
    )
