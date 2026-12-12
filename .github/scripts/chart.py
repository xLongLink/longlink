# /// script
# requires-python = ">=3.12"
# dependencies = ["PyYAML==6.0.3", "httpx2==2.18.0"]
# ///
# ruff: noqa: S404, S603
import os
import re
import json
import yaml
import httpx2
import shutil
import hashlib
import pathlib
import argparse
import tempfile
import textwrap
import subprocess
import urllib.parse
from enum import Enum, auto
from typing import overload, override
from dataclasses import dataclass
from collections.abc import Iterator

CHART = pathlib.Path("k8s/chart")
COMPONENTS = ("cloudnative-pg", "knative-stack")

type ManifestValue = str | int | float | bool | list[ManifestValue] | dict[str, ManifestValue] | None
type Manifest = dict[str, ManifestValue]


class Missing(Enum):
    """Distinguish a removed manifest value from an explicit null."""

    VALUE = auto()


MISSING = Missing.VALUE


@dataclass(frozen=True)
class ReleaseAsset:
    """Identify an upstream release asset."""

    name: str
    browser_download_url: str


@dataclass(frozen=True)
class Release:
    """Hold the GitHub release fields consumed by the updater."""

    draft: bool
    tag_name: str
    prerelease: bool
    assets: tuple[ReleaseAsset, ...] = ()

    @classmethod
    def from_payload(cls, payload: object) -> "Release":
        """Validate release metadata received from GitHub.

        Returns:
            The release and its downloadable assets.

        Raises:
            TypeError: If the response fields have invalid types.

        """
        if not isinstance(payload, dict):
            msg = "Invalid GitHub release: expected an object"
            raise TypeError(msg)
        tag = payload.get("tag_name")
        draft = payload.get("draft")
        prerelease = payload.get("prerelease")
        assets = payload.get("assets", [])
        if not isinstance(tag, str) or not isinstance(draft, bool) or not isinstance(prerelease, bool) or not isinstance(assets, list):
            msg = "Invalid GitHub release fields"
            raise TypeError(msg)
        parsed_assets = []
        for item in assets:
            if not isinstance(item, dict):
                msg = "Invalid GitHub release asset: expected an object"
                raise TypeError(msg)
            name = item.get("name")
            url = item.get("browser_download_url")
            if not isinstance(name, str) or not isinstance(url, str):
                msg = "Invalid GitHub release asset fields"
                raise TypeError(msg)
            parsed_assets.append(ReleaseAsset(name=name, browser_download_url=url))
        return cls(draft=draft, tag_name=tag, prerelease=prerelease, assets=tuple(parsed_assets))


class ManifestDumper(yaml.SafeDumper):
    """Match the vendored manifests' indented lists and literal multiline strings."""

    @override
    def increase_indent(self, flow: bool = False, indentless: bool = False) -> None:
        """Indent sequences beneath keys, keeping one space after each dash."""
        super().increase_indent(flow, indentless=False)
        if self.sequence_context and self.indent is not None:
            self.indent -= self.best_indent - 2

    def represent_scalar(self, tag: str, value: str, style: str | None = None) -> yaml.nodes.ScalarNode:
        """Keep multiline string values readable without changing their contents.

        Returns:
            The scalar node with literal style for multiline strings.

        """
        if tag == "tag:yaml.org,2002:str" and "\n" in value:
            style = "|"
        return super().represent_scalar(tag, value, style)


def _https_url(url: str) -> urllib.parse.ParseResult:
    """Validate a download destination.

    Returns:
        The parsed HTTPS URL.

    Raises:
        ValueError: If the URL is malformed, lacks a host, or includes credentials.

    """
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme != "https" or not parsed.hostname or parsed.username is not None or parsed.password is not None:
        msg = "Unsafe download URL: HTTPS without embedded credentials is required"
        raise ValueError(msg)
    if parsed.port == 0:
        msg = "Unsafe download URL: port must be positive"
        raise ValueError(msg)
    return parsed


def download(url: str, *, api: bool = False, headers: dict[str, str] | None = None) -> bytes:
    """Download HTTPS resources without forwarding credentials across origins.

    Returns:
        The downloaded response body.

    Raises:
        ValueError: If a URL is unsafe or GitHub authentication targets another host.

    """
    parsed = _https_url(url)
    request_headers = httpx2.Headers(headers)
    if api:
        if parsed.netloc != "api.github.com":
            msg = "GitHub authentication requires api.github.com"
            raise ValueError(msg)
        request_headers["Accept"] = "application/vnd.github+json"
        if os.environ.get("GH_TOKEN"):
            request_headers["Authorization"] = f"Bearer {os.environ['GH_TOKEN']}"
    origin = (parsed.hostname, parsed.port or 443)
    credentials_allowed = True

    def validate_request(request: httpx2.Request) -> None:
        """Reject unsafe destinations before sending any request headers."""
        nonlocal credentials_allowed
        destination = _https_url(str(request.url))
        credentials_allowed = credentials_allowed and (destination.hostname, destination.port or 443) == origin
        for name in ("authorization", "cookie", "proxy-authorization"):
            if not credentials_allowed:
                request.headers.pop(name, None)
            elif name in request_headers:
                request.headers.setdefault(name, request_headers[name])

    client = httpx2.Client(timeout=60, follow_redirects=True, event_hooks={"request": [validate_request]})
    with client:
        response = client.get(url, headers=request_headers)
        response.raise_for_status()
        return response.content


def version(value: str) -> tuple[int, ...]:
    """Parse a stable semantic version.

    Returns:
        Major, minor, and patch components.

    Raises:
        ValueError: If the value is not a supported stable version tag.

    """
    if not re.fullmatch(r"(?:knative-)?v?\d+\.\d+\.\d+", value):
        msg = f"Not a stable version: {value}"
        raise ValueError(msg)
    return tuple(map(int, value.removeprefix("knative-").removeprefix("v").split(".")))


def releases(repository: str) -> list[Release]:
    """Read stable GitHub releases, including older supported release lines.

    Returns:
        Stable, published releases from the bounded GitHub listing.

    Raises:
        TypeError: If GitHub returns malformed release metadata.
        ValueError: If pagination exceeds its safety limit.

    """
    result = []
    for page in range(1, 11):
        batch = json.loads(download(f"https://api.github.com/repos/{repository}/releases?per_page=100&page={page}", api=True))
        if not isinstance(batch, list):
            msg = "Invalid GitHub release response: expected a list"
            raise TypeError(msg)
        for payload in batch:
            release = Release.from_payload(payload)
            if not release.draft and not release.prerelease and re.fullmatch(r"(?:knative-)?v?\d+\.\d+\.\d+", release.tag_name):
                result.append(release)
        if len(batch) < 100:
            return result
    msg = "Release pagination exceeded its safety limit"
    raise ValueError(msg)


def registry(repository: str) -> tuple[str, dict[str, str]]:
    """Authenticate only the two supported public image repositories.

    Returns:
        Registry image path and its scoped authorization header.

    Raises:
        ValueError: If the repository is unsupported.

    """
    if repository == "ghcr.io/cloudnative-pg/cloudnative-pg":
        host = "ghcr.io"
        name = "cloudnative-pg/cloudnative-pg"
        service = "ghcr.io"
        endpoint = "https://ghcr.io/token"
    elif repository == "envoyproxy/envoy":
        host = "registry-1.docker.io"
        name = "envoyproxy/envoy"
        service = "registry.docker.io"
        endpoint = "https://auth.docker.io/token"
    else:
        msg = f"Unsupported image repository: {repository}"
        raise ValueError(msg)
    query = urllib.parse.urlencode({"service": service, "scope": f"repository:{name}:pull"})
    token = json.loads(download(f"{endpoint}?{query}"))["token"]
    return f"{host}/{name}", {"Authorization": f"Bearer {token}"}


def image_digest(repository: str, tag: str) -> str:
    """Hash the registry's multi-platform index bytes.

    Returns:
        SHA-256 digest of the original index response.

    Raises:
        ValueError: If the repository is unsupported or the index lacks a supported architecture.

    """
    target, headers = registry(repository)
    headers["Accept"] = "application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json"
    host, name = target.split("/", 1)
    payload = download(f"https://{host}/v2/{name}/manifests/{urllib.parse.quote(tag, safe='')}", headers=headers)
    manifest = json.loads(payload)
    platforms = {item.get("platform", {}).get("architecture") for item in manifest.get("manifests", [])}
    if not {"amd64", "arm64"} <= platforms:
        msg = f"{repository}:{tag} is not an amd64/arm64 image index"
        raise ValueError(msg)
    return f"sha256:{hashlib.sha256(payload).hexdigest()}"


def _named_items(values: list[ManifestValue], path: str) -> Manifest | None:
    """Index nonempty named lists for a three-way merge.

    Returns:
        The indexed values, or None if this is not a named list.

    Raises:
        ValueError: If names are duplicated.

    """
    if not values:
        return None
    indexed: Manifest = {}
    for item in values:
        if not isinstance(item, dict):
            return None
        name = item.get("name")
        if not isinstance(name, str):
            return None
        if name in indexed:
            msg = f"Duplicate list names at {path}"
            raise ValueError(msg)
        indexed[name] = item
    return indexed


@overload
def merge[T: ManifestValue](base: dict[str, T], local: dict[str, T], remote: dict[str, T], path: str = "") -> dict[str, T]: ...


@overload
def merge(
    base: ManifestValue | Missing,
    local: ManifestValue | Missing,
    remote: ManifestValue | Missing,
    path: str = "",
) -> ManifestValue | Missing: ...


def merge(
    base: ManifestValue | Missing,
    local: ManifestValue | Missing,
    remote: ManifestValue | Missing,
    path: str = "",
) -> ManifestValue | Missing:
    """Three-way merge objects, refusing overlapping upstream and local edits.

    Returns:
        Merged values, preserving explicit nulls and independent edits.

    Raises:
        ValueError: If edits conflict or named lists contain duplicate names.

    """
    if local == base:
        return remote
    if remote in (base, local):
        return local
    if isinstance(base, dict) and isinstance(local, dict) and isinstance(remote, dict):
        merged: Manifest = {}
        for key in dict.fromkeys([*local, *remote, *base]):
            value = merge(base.get(key, MISSING), local.get(key, MISSING), remote.get(key, MISSING), f"{path}/{key}")
            if value is not Missing.VALUE:
                merged[key] = value
        return merged
    if isinstance(base, list) and isinstance(local, list) and isinstance(remote, list):
        base_items = _named_items(base, path)
        local_items = _named_items(local, path)
        remote_items = _named_items(remote, path)
        if base_items is not None and local_items is not None and remote_items is not None:
            return list(merge(base_items, local_items, remote_items, path).values())
    msg = f"Conflicting local and upstream changes at {path}"
    raise ValueError(msg)


def _manifest_value(value: object, ancestors: frozenset[int] = frozenset()) -> ManifestValue:
    """Read a JSON-compatible Kubernetes manifest value.

    Returns:
        The typed manifest value.

    Raises:
        TypeError: If a value cannot be represented in a Kubernetes JSON document.
        ValueError: If YAML aliases form a cycle.

    """
    if value is None or isinstance(value, (str, int, float, bool)):
        return value
    if id(value) in ancestors:
        msg = "Cyclic Kubernetes manifest"
        raise ValueError(msg)
    ancestors |= {id(value)}
    if isinstance(value, list):
        return [_manifest_value(item, ancestors) for item in value]
    if isinstance(value, dict):
        result = {}
        for key, item in value.items():
            if not isinstance(key, str):
                msg = "Kubernetes manifest keys must be strings"
                raise TypeError(msg)
            result[key] = _manifest_value(item, ancestors)
        return result
    msg = f"Unsupported Kubernetes manifest value: {type(value).__name__}"
    raise TypeError(msg)


def _resource_identity(document: Manifest) -> str:
    """Validate the fields identifying a Kubernetes resource.

    Returns:
        API version, kind, namespace, and name joined as a resource key.

    Raises:
        TypeError: If metadata or identity fields have invalid types.
        ValueError: If a required identity field is absent or empty.

    """
    metadata = document.get("metadata")
    if not isinstance(metadata, dict):
        msg = "Kubernetes resource metadata must be an object"
        raise TypeError(msg)
    identity = (document.get("apiVersion"), document.get("kind"), metadata.get("namespace", ""), metadata.get("name"))
    if any(value is None for value in identity):
        msg = "Kubernetes resource requires apiVersion, kind, and metadata.name"
        raise ValueError(msg)
    parts = []
    for value in identity:
        if not isinstance(value, str):
            msg = "Kubernetes resource identity fields must be strings"
            raise TypeError(msg)
        parts.append(value)
    if "" in {parts[0], parts[1], parts[3]}:
        msg = "Kubernetes resource identity fields must not be empty"
        raise ValueError(msg)
    return "/".join(parts)


def documents(payload: bytes | str) -> dict[str, Manifest]:
    """Index Kubernetes documents by resource identity.

    Returns:
        Validated resources indexed by API version, kind, namespace, and name.

    Raises:
        TypeError: If a document contains unsupported values or invalid identity field types.
        ValueError: If resources lack an identity, are duplicated, or the manifest is empty or cyclic.

    """
    result = {}
    for raw in yaml.safe_load_all(payload):
        if raw is None:
            continue
        document = _manifest_value(raw)
        if not isinstance(document, dict):
            msg = "Kubernetes resource must be an object"
            raise TypeError(msg)
        key = _resource_identity(document)
        if key in result:
            msg = f"Duplicate Kubernetes resource: {key}"
            raise ValueError(msg)
        result[key] = document
    if not result:
        msg = "Empty Kubernetes manifest"
        raise ValueError(msg)
    return result


def manifest_edits(node: yaml.Node, local: ManifestValue, merged: ManifestValue, indent: int = 0) -> list[tuple[int, int, str]]:
    """Replace changed leaves, serializing only structurally changed subtrees.

    Returns:
        Source spans and replacement text for changed values.

    Raises:
        ValueError: If a changed node lacks source marks.

    """
    if local == merged:
        return []
    if isinstance(node, yaml.MappingNode) and isinstance(local, dict) and isinstance(merged, dict) and local.keys() == merged.keys():
        edits = []
        for key, value in node.value:
            edits.extend(manifest_edits(value, local[key.value], merged[key.value], key.start_mark.column))
        return edits
    if isinstance(node, yaml.SequenceNode) and isinstance(local, list) and isinstance(merged, list) and len(local) == len(merged):
        edits = []
        for value, before, after in zip(node.value, local, merged, strict=True):
            edits.extend(manifest_edits(value, before, after, max(0, value.start_mark.column - 2)))
        return edits

    start = node.start_mark
    end = node.end_mark
    if start is None or end is None:
        msg = "Manifest source marks are required for formatting"
        raise ValueError(msg)
    text = _replacement_text(node, merged, indent)

    # Implicit nulls occupy no source text after their colon or dash.
    if start.index == end.index:
        text = " " + text
    return [(start.index, end.index, text)]


def _replacement_text(node: yaml.Node, merged: ManifestValue, indent: int) -> str:
    """Serialize a changed subtree using its original quoting and indentation.

    Returns:
        Replacement YAML aligned with the original source node.

    """
    start = node.start_mark
    end = node.end_mark
    # Preserve scalar quoting; inline collection replacements must remain valid after their key.
    replacement = yaml.compose(yaml.safe_dump(merged))
    if isinstance(node, yaml.ScalarNode) and isinstance(replacement, yaml.ScalarNode) and isinstance(merged, str):
        replacement.style = node.style
    if isinstance(replacement, (yaml.MappingNode, yaml.SequenceNode)):
        replacement.flow_style = node.flow_style if isinstance(node, (yaml.MappingNode, yaml.SequenceNode)) else True
    text = yaml.serialize(replacement, Dumper=ManifestDumper, indent=4, width=100, allow_unicode=True).removesuffix("...\n")
    padding = start.column if isinstance(node, (yaml.MappingNode, yaml.SequenceNode)) else indent
    text = textwrap.indent(text, " " * padding)[padding:]
    if isinstance(node, (yaml.MappingNode, yaml.SequenceNode)) and not node.flow_style:
        text += " " * end.column
    elif end.column != 0:
        text = text.removesuffix("\n")

    return text


def format_manifests(original: str, merged: dict[str, Manifest]) -> str:
    """Apply source edits without reformatting unchanged documents or scalar values.

    Returns:
        YAML text representing the merged resources.

    Raises:
        ValueError: If source documents are invalid or formatting changes the merged values.

    """
    local = documents(original)
    nodes = [
        (index, node) for index, node in enumerate(yaml.compose_all(original)) if node is not None and node.tag != "tag:yaml.org,2002:null"
    ]
    starts = [event.start_mark.index for event in yaml.parse(original) if isinstance(event, yaml.DocumentStartEvent)]
    starts[0] = 0
    starts.append(len(original))
    edits = []
    for identity, (index, node) in zip(local, nodes, strict=True):
        if identity in merged:
            edits.extend(manifest_edits(node, local[identity], merged[identity]))
        else:
            edits.append((starts[index], starts[index + 1], ""))
    formatted = original
    for start, end, text in sorted(edits, reverse=True):
        formatted = formatted[:start] + text + formatted[end:]

    # Append new resources and reject any source edit that changes the intended YAML values.
    added = [document for identity, document in merged.items() if identity not in local]
    if added:
        if formatted and not formatted.endswith("\n"):
            formatted += "\n"
        formatted += yaml.dump_all(
            added,
            Dumper=ManifestDumper,
            explicit_start=True,
            sort_keys=True,
            indent=4,
            width=100,
            allow_unicode=True,
        )
    if documents(formatted) != merged:
        msg = "Formatted manifests do not match the merged resources"
        raise ValueError(msg)
    return formatted


def asset(repository: str, release: Release, filename: str) -> bytes:
    """Download an exact release asset from its trusted upstream URL.

    Returns:
        The release asset's downloaded bytes.

    Raises:
        ValueError: If the asset is missing, duplicated, or has an untrusted URL.

    """
    expected = f"https://github.com/{repository}/releases/download/{release.tag_name}/{filename}"
    matches = [item for item in release.assets if item.name == filename and item.browser_download_url == expected]
    if len(matches) != 1:
        msg = f"Missing trusted release asset: {expected}"
        raise ValueError(msg)
    return download(expected)


def manifest_version(path: pathlib.Path) -> str:
    """Require a single consistent upstream release label.

    Returns:
        The unique version label found in the UTF-8 manifest.

    Raises:
        ValueError: If the manifest has no version label or has conflicting versions.

    """
    versions = set(re.findall(r"app\.kubernetes\.io/version: ['\"]?(\d+\.\d+\.\d+)", path.read_text(encoding="utf-8")))
    if len(versions) != 1:
        msg = f"Expected one release version in {path}"
        raise ValueError(msg)
    return versions.pop()


def images(document: ManifestValue) -> Iterator[tuple[Manifest, str, str]]:
    """Find container image references throughout a manifest.

    Yields:
        Mutable parent mapping, image key, and current image reference.

    """
    if isinstance(document, dict):
        for key, value in document.items():
            if key in {"image", "queue-sidecar-image"} and isinstance(value, str):
                yield document, key, value
            else:
                yield from images(value)
    elif isinstance(document, list):
        for value in document:
            yield from images(value)


def pin_upstream(base: dict[str, Manifest], local: dict[str, Manifest], remote: dict[str, Manifest]) -> None:
    """Refresh upstream Envoy's supported tag rather than retaining an obsolete pin."""
    envoy = "docker.io/envoyproxy/envoy"
    local_pins = {
        reference
        for document in local.values()
        for _parent, _key, reference in images(document)
        if reference.startswith(f"{envoy}@sha256:")
    }
    for document in base.values():
        for parent, key, reference in images(document):
            if reference.startswith(f"{envoy}:"):
                if len(local_pins) != 1:
                    raise ValueError("Expected one immutable local Envoy override")
                parent[key] = next(iter(local_pins))
    for document in remote.values():
        for parent, key, reference in images(document):
            if "@sha256:" not in reference:
                if not reference.startswith(f"{envoy}:"):
                    raise ValueError(f"Unexpected mutable upstream image: {reference}")
                parent[key] = f"{envoy}@{image_digest('envoyproxy/envoy', reference.rsplit(':', 1)[1])}"


def merge_manifests(
    base: dict[str, Manifest],
    local: dict[str, Manifest],
    remote: dict[str, Manifest],
    current: str,
    latest: str,
) -> dict[str, Manifest]:
    """Merge release resources while preserving omissions and immutable images.

    Returns:
        Merged resources without modifying the input manifests.

    Raises:
        TypeError: If omitted resource metadata or labels are malformed.
        ValueError: If edits conflict or a merged image is mutable.

    """
    latest_version = ".".join(map(str, version(latest)))
    # Version-only label changes must not restore intentionally omitted resources.
    for identity in base.keys() - local.keys():
        if identity not in remote:
            continue
        resource = remote[identity]
        metadata = resource.get("metadata")
        if not isinstance(metadata, dict):
            msg = "Kubernetes resource metadata must be an object"
            raise TypeError(msg)
        labels = metadata.get("labels", {})
        if not isinstance(labels, dict):
            msg = "Kubernetes resource labels must be an object"
            raise TypeError(msg)
        if labels.get("app.kubernetes.io/version") == latest_version:
            unchanged = {
                **resource,
                "metadata": {**metadata, "labels": {**labels, "app.kubernetes.io/version": current}},
            }
            if unchanged == base[identity]:
                remote = {**remote, identity: unchanged}
    merged = merge(base, local, remote)
    for document in merged.values():
        for _parent, _key, reference in images(document):
            if not re.search(r"@sha256:[0-9a-f]{64}$", reference):
                msg = f"Mutable merged image: {reference}"
                raise ValueError(msg)
    return merged


def update_manifests(component: str, candidate: pathlib.Path) -> str:
    """Refresh complete release assets while retaining nonconflicting local changes."""
    serving = component == "knative"
    repository = "knative/serving" if serving else "knative-extensions/net-kourier"
    filename = "serving.yaml" if serving else "kourier.yaml"
    current = manifest_version(CHART / "files" / filename)
    peer = manifest_version(CHART / "files" / ("kourier.yaml" if serving else "serving.yaml"))
    available = releases(repository)
    compatible = [release for release in available if version(release.tag_name)[:2] == version(peer)[:2]]
    if not compatible:
        raise ValueError(f"No {component} release compatible with peer {peer}")
    latest = max(compatible, key=lambda release: version(release.tag_name))
    if version(latest.tag_name) < version(current):
        raise ValueError(f"Refusing to downgrade {component} {current}")
    previous = next((release for release in available if version(release.tag_name) == version(current)), None)
    if previous is None:
        raise ValueError(f"Cannot find upstream baseline for {component} {current}")
    files = (
        {"files/serving.yaml": "serving-core.yaml", "crds/serving-crds.yaml": "serving-crds.yaml"}
        if serving
        else {"files/kourier.yaml": "kourier.yaml"}
    )
    changed = []
    envoy_changes = []
    for local_path, upstream_filename in files.items():
        baseline = asset(repository, previous, upstream_filename)
        base = documents(baseline)
        original = (CHART / local_path).read_text()
        local = documents(original)
        upstream = baseline if previous.tag_name == latest.tag_name else asset(repository, latest, upstream_filename)
        remote = documents(upstream)
        pin_upstream(base, local, remote)
        try:
            merged = merge_manifests(base, local, remote, current, latest.tag_name)
        except (TypeError, ValueError) as exc:
            exc.add_note(f"Manifest: {local_path}")
            raise
        if merged != local:
            (candidate / local_path).write_text(format_manifests(original, merged))
            changed.append(local_path)
            old_envoy = {
                reference
                for document in local.values()
                for _parent, _key, reference in images(document)
                if "envoyproxy/envoy@" in reference
            }
            new_envoy = {
                reference
                for document in merged.values()
                for _parent, _key, reference in images(document)
                if "envoyproxy/envoy@" in reference
            }
            if old_envoy != new_envoy:
                envoy_changes.append(f"Envoy {', '.join(sorted(old_envoy))} -> {', '.join(sorted(new_envoy))}")
    report = (
        f"{component} {current} -> {latest.tag_name} ({', '.join(changed)})"
        if changed
        else f"{component} {current} is current on compatible line (peer {peer})"
    )
    newest = max(available, key=lambda release: version(release.tag_name))
    if version(newest.tag_name) > version(latest.tag_name):
        report += f"; blocked {newest.tag_name}: requires coordinated Serving/Kourier upgrade"
    return "; ".join([report, *envoy_changes])


def update_cnpg(candidate: pathlib.Path, helm: pathlib.Path) -> str:
    """Keep the official archive and matching operator image in sync."""
    index = yaml.safe_load(download("https://cloudnative-pg.github.io/charts/index.yaml"))
    stable = [
        entry
        for entry in index["entries"]["cloudnative-pg"]
        if re.fullmatch(r"\d+\.\d+\.\d+", entry["version"]) and re.fullmatch(r"\d+\.\d+\.\d+", str(entry["appVersion"]))
    ]
    release = max(stable, key=lambda entry: version(entry["version"]))
    metadata = (CHART / "Chart.yaml").read_text()
    dependency = re.compile(
        r"(- name: cloudnative-pg\n[ \t]+version: )([0-9.]+)(\n[ \t]+repository: https://cloudnative-pg\.github\.io/charts)"
    )
    current = dependency.search(metadata)
    if current is None:
        raise ValueError("Expected the official CloudNativePG dependency repository")
    if version(release["version"]) <= version(current[2]):
        return f"CloudNativePG chart {current[2]} is current"
    app_version = str(release["appVersion"])
    tag = f"{app_version}@{image_digest('ghcr.io/cloudnative-pg/cloudnative-pg', app_version)}"
    values = (CHART / "values.yaml").read_text()
    image = re.compile(r"\A(cloudnative-pg:\n[ \t]+image:\n[ \t]+tag: )\d+\.\d+\.\d+@sha256:[0-9a-f]{64}(?=\n|$)")
    if image.search(values) is None:
        raise ValueError("Expected an immutable CloudNativePG image override")
    (candidate / "Chart.yaml").write_text(dependency.sub(lambda match: match[1] + release["version"] + match[3], metadata))
    (candidate / "values.yaml").write_text(image.sub(lambda match: match[1] + tag, values))
    subprocess.run(
        [
            helm,
            "pull",
            "cloudnative-pg",
            "--repo",
            "https://cloudnative-pg.github.io/charts",
            "--version",
            release["version"],
            "--destination",
            str(candidate.parent),
        ],
        check=True,
    )
    upstream = candidate.parent / f"cloudnative-pg-{release['version']}.tgz"
    result = subprocess.run([helm, "show", "chart", str(upstream)], check=True, capture_output=True, text=True)
    downloaded = yaml.safe_load(result.stdout)
    if downloaded["version"] != release["version"] or str(downloaded["appVersion"]) != app_version:
        raise ValueError("Downloaded chart has unexpected version or appVersion")
    for archive in (candidate / "charts").glob("cloudnative-pg-*.tgz"):
        archive.unlink()
    shutil.copyfile(upstream, candidate / "charts" / upstream.name)
    return f"CloudNativePG chart {current[2]} -> {release['version']}, operator {tag}"


def validate(candidate: pathlib.Path, helm: pathlib.Path) -> None:
    """Validate a self-contained chart before publishing staged files."""
    subprocess.run([helm, "lint", str(candidate), "--values", "dev/values.yaml"], check=True)
    result = subprocess.run(
        [
            helm,
            "template",
            "longlink-compute",
            str(candidate),
            "--namespace",
            "longlink-system",
            "--include-crds",
            "--values",
            "dev/values.yaml",
        ],
        check=True,
        capture_output=True,
        text=True,
    )
    documents(result.stdout)
    values = yaml.safe_load((candidate / "values.yaml").read_text())
    operator = f"ghcr.io/cloudnative-pg/cloudnative-pg:{values['cloudnative-pg']['image']['tag']}"
    if not re.search(rf"image: ['\"]?{re.escape(operator)}['\"]?\s*$", result.stdout, re.MULTILINE):
        raise ValueError("Rendered operator does not use the matching immutable image")
    result = subprocess.run(
        [
            helm,
            "template",
            "longlink-compute",
            str(candidate),
            "--namespace",
            "longlink-system",
            "--include-crds",
            "--values",
            "dev/values.yaml",
            "--set",
            "gateway.service.type=LoadBalancer",
            "--set",
            "storage.service.type=LoadBalancer",
        ],
        check=True,
        capture_output=True,
        text=True,
    )
    documents(result.stdout)
    documents((candidate / "tests/knative-service.yaml").read_text())
    subprocess.run([helm, "package", str(candidate), "--destination", str(candidate.parent)], check=True)


def run(component: str) -> None:
    """Stage every change and publish only after all validation succeeds."""
    executable = shutil.which("helm")
    if executable is None:
        raise FileNotFoundError("Helm executable not found on PATH")
    helm = pathlib.Path(executable).absolute()
    with tempfile.TemporaryDirectory() as directory:
        candidate = pathlib.Path(directory) / "chart"
        shutil.copytree(CHART, candidate)
        if component == "cloudnative-pg":
            report = update_cnpg(candidate, helm)
        else:
            serving = update_manifests("knative", candidate)
            kourier = update_manifests("kourier", candidate)
            report = f"{serving}; {kourier}"
        changed = [
            path
            for path in candidate.rglob("*")
            if path.is_file()
            and (
                not (CHART / path.relative_to(candidate)).exists()
                or path.read_bytes() != (CHART / path.relative_to(candidate)).read_bytes()
            )
        ]
        if changed:
            validate(candidate, helm)
            for path in changed:
                shutil.copyfile(path, CHART / path.relative_to(candidate))
            for archive in (CHART / "charts").glob("cloudnative-pg-*.tgz"):
                if not (candidate / "charts" / archive.name).exists():
                    archive.unlink()
        print(report)


def main() -> None:
    """Refresh one vendored dependency unit."""
    parser = argparse.ArgumentParser(description="Refresh vendored Kubernetes dependencies.")
    parser.add_argument("--component", choices=COMPONENTS, default="cloudnative-pg")
    arguments = parser.parse_args()
    run(arguments.component)


if __name__ == "__main__":
    main()
