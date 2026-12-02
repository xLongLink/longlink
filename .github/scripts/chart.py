# ruff: noqa: ANN401, S404, S603, S607
import os
import re
import json
import yaml
import shutil
import hashlib
import pathlib
import argparse
import tempfile
import textwrap
import subprocess
import urllib.parse
import urllib.request
from typing import Any

CHART = pathlib.Path("k8s/chart")
COMPONENTS = ("cloudnative-pg", "knative-stack")
MISSING = object()


class ManifestDumper(yaml.SafeDumper):
    """Match the vendored manifests' indented lists and literal multiline strings."""

    def increase_indent(self, flow: bool = False, indentless: bool = False) -> None:  # noqa: ARG002 - Always indent manifest sequences.
        """Indent sequences beneath keys, keeping one space after each dash."""
        super().increase_indent(flow, indentless=False)
        if self.sequence_context and self.indent is not None:
            self.indent -= self.best_indent - 2

    def represent_scalar(self, tag: str, value: str, style: str | None = None) -> yaml.nodes.ScalarNode:
        """Keep multiline string values readable without changing their contents."""
        if tag == "tag:yaml.org,2002:str" and "\n" in value:
            style = "|"
        return super().represent_scalar(tag, value, style)


def download(url: str, *, api: bool = False, headers: dict[str, str] | None = None) -> bytes:
    """Download only HTTPS resources, keeping GitHub credentials on its API."""
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme != "https" or parsed.username or parsed.password:
        raise ValueError(f"Unsafe download URL: {url}")
    request_headers = dict(headers or {})
    if api:
        if parsed.netloc != "api.github.com":
            raise ValueError("GitHub authentication requires api.github.com")
        request_headers["Accept"] = "application/vnd.github+json"
        if os.environ.get("GH_TOKEN"):
            request_headers["Authorization"] = f"Bearer {os.environ['GH_TOKEN']}"
    request = urllib.request.Request(url, headers=request_headers)  # noqa: S310 - HTTPS checked above.
    with urllib.request.urlopen(request, timeout=60) as response:  # noqa: S310 - HTTPS checked above.
        return response.read()


def version(value: str) -> tuple[int, ...]:
    """Parse a stable semantic version."""
    if not re.fullmatch(r"(?:knative-)?v?\d+\.\d+\.\d+", value):
        raise ValueError(f"Not a stable version: {value}")
    return tuple(map(int, value.removeprefix("knative-").removeprefix("v").split(".")))


def releases(repository: str) -> list[dict[str, Any]]:
    """Read stable GitHub releases, including older supported release lines."""
    result = []
    for page in range(1, 11):
        batch = json.loads(download(f"https://api.github.com/repos/{repository}/releases?per_page=100&page={page}", api=True))
        if not isinstance(batch, list):
            raise ValueError("Invalid GitHub release response")
        result.extend(
            release
            for release in batch
            if not release["draft"] and not release["prerelease"] and re.fullmatch(r"(?:knative-)?v?\d+\.\d+\.\d+", release["tag_name"])
        )
        if len(batch) < 100:
            return result
    raise ValueError("Release pagination exceeded its safety limit")


def registry(repository: str) -> tuple[str, dict[str, str]]:
    """Authenticate only the two supported public image repositories."""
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
        raise ValueError(f"Unsupported image repository: {repository}")
    query = urllib.parse.urlencode({"service": service, "scope": f"repository:{name}:pull"})
    token = json.loads(download(f"{endpoint}?{query}"))["token"]
    return f"{host}/{name}", {"Authorization": f"Bearer {token}"}


def image_digest(repository: str, tag: str) -> str:
    """Hash the registry's multi-platform index bytes."""
    target, headers = registry(repository)
    headers["Accept"] = "application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json"
    host, name = target.split("/", 1)
    payload = download(f"https://{host}/v2/{name}/manifests/{urllib.parse.quote(tag, safe='')}", headers=headers)
    manifest = json.loads(payload)
    platforms = {item.get("platform", {}).get("architecture") for item in manifest.get("manifests", [])}
    if not {"amd64", "arm64"} <= platforms:
        raise ValueError(f"{repository}:{tag} is not an amd64/arm64 image index")
    return f"sha256:{hashlib.sha256(payload).hexdigest()}"


def merge(base: Any, local: Any, remote: Any, path: str = "") -> Any:
    """Three-way merge objects, refusing overlapping upstream and local edits."""
    if local == base:
        return remote
    if remote == base or local == remote:
        return local
    if all(isinstance(value, dict) for value in (base, local, remote)):
        merged = {}
        for key in dict.fromkeys([*local, *remote, *base]):
            value = merge(base.get(key, MISSING), local.get(key, MISSING), remote.get(key, MISSING), f"{path}/{key}")
            if value is not MISSING:
                merged[key] = value
        return merged
    if all(
        isinstance(value, list) and value and all(isinstance(item, dict) and "name" in item for item in value)
        for value in (base, local, remote)
    ):
        indexed = [{item["name"]: item for item in value} for value in (base, local, remote)]
        if any(len(index) != len(value) for index, value in zip(indexed, (base, local, remote), strict=True)):
            raise ValueError(f"Duplicate list names at {path}")
        return list(merge(*indexed, path).values())
    raise ValueError(f"Conflicting local and upstream changes at {path}")


def documents(payload: bytes | str) -> dict[str, Any]:
    """Index Kubernetes documents by resource identity."""
    result = {}
    for document in yaml.safe_load_all(payload):
        if document is None:
            continue
        metadata = document["metadata"]
        key = "/".join((document["apiVersion"], document["kind"], metadata.get("namespace", ""), metadata["name"]))
        if key in result:
            raise ValueError(f"Duplicate Kubernetes resource: {key}")
        result[key] = document
    if not result:
        raise ValueError("Empty Kubernetes manifest")
    return result


def manifest_edits(node: yaml.Node, local: Any, merged: Any, indent: int = 0) -> list[tuple[int, int, str]]:
    """Replace changed leaves, serializing only structurally changed subtrees."""
    if local == merged:
        return []
    if isinstance(node, yaml.MappingNode) and isinstance(merged, dict) and local.keys() == merged.keys():
        edits = []
        for key, value in node.value:
            edits.extend(manifest_edits(value, local[key.value], merged[key.value], key.start_mark.column))
        return edits
    if isinstance(node, yaml.SequenceNode) and isinstance(merged, list) and len(local) == len(merged):
        edits = []
        for value, before, after in zip(node.value, local, merged, strict=True):
            edits.extend(manifest_edits(value, before, after, max(0, value.start_mark.column - 2)))
        return edits

    # Preserve scalar quoting; inline collection replacements must remain valid after their key.
    start = node.start_mark
    end = node.end_mark
    if start is None or end is None:
        raise ValueError("Manifest source marks are required for formatting")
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

    # Implicit nulls occupy no source text after their colon or dash.
    if start.index == end.index:
        text = " " + text
    return [(start.index, end.index, text)]


def format_manifests(original: str, merged: dict[str, Any]) -> str:
    """Apply source edits without reformatting unchanged documents or scalar values."""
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
            added, Dumper=ManifestDumper, explicit_start=True, sort_keys=True, indent=4, width=100, allow_unicode=True
        )
    if documents(formatted) != merged:
        raise ValueError("Formatted manifests do not match the merged resources")
    return formatted


def asset(repository: str, release: dict[str, Any], filename: str) -> bytes:
    """Download an exact release asset from its trusted upstream URL."""
    expected = f"https://github.com/{repository}/releases/download/{release['tag_name']}/{filename}"
    matches = [item for item in release["assets"] if item["name"] == filename and item["browser_download_url"] == expected]
    if len(matches) != 1:
        raise ValueError(f"Missing trusted release asset: {expected}")
    return download(expected)


def manifest_version(path: pathlib.Path) -> str:
    """Require a single consistent upstream release label."""
    versions = set(re.findall(r"app\.kubernetes\.io/version: ['\"]?(\d+\.\d+\.\d+)", path.read_text()))
    if len(versions) != 1:
        raise ValueError(f"Expected one release version in {path}")
    return versions.pop()


def images(document: Any) -> list[tuple[dict[str, Any], str]]:
    """Find container image references throughout a manifest."""
    result = []
    if isinstance(document, dict):
        for key, value in document.items():
            if key in ("image", "queue-sidecar-image") and isinstance(value, str):
                result.append((document, key))
            else:
                result.extend(images(value))
    elif isinstance(document, list):
        for value in document:
            result.extend(images(value))
    return result


def pin_upstream(base: dict[str, Any], local: dict[str, Any], remote: dict[str, Any]) -> None:
    """Refresh upstream Envoy's supported tag rather than retaining an obsolete pin."""
    envoy = "docker.io/envoyproxy/envoy"
    local_pins = {parent[key] for parent, key in images(local) if parent[key].startswith(f"{envoy}@sha256:")}
    for parent, key in images(base):
        if parent[key].startswith(f"{envoy}:"):
            if len(local_pins) != 1:
                raise ValueError("Expected one immutable local Envoy override")
            parent[key] = next(iter(local_pins))
    for parent, key in images(remote):
        reference = parent[key]
        if "@sha256:" not in reference:
            if not reference.startswith(f"{envoy}:"):
                raise ValueError(f"Unexpected mutable upstream image: {reference}")
            parent[key] = f"{envoy}@{image_digest('envoyproxy/envoy', reference.rsplit(':', 1)[1])}"


def update_manifests(component: str, candidate: pathlib.Path) -> str:
    """Refresh complete release assets while retaining nonconflicting local changes."""
    serving = component == "knative"
    repository = "knative/serving" if serving else "knative-extensions/net-kourier"
    filename = "serving.yaml" if serving else "kourier.yaml"
    current = manifest_version(CHART / "files" / filename)
    peer = manifest_version(CHART / "files" / ("kourier.yaml" if serving else "serving.yaml"))
    available = releases(repository)
    compatible = [release for release in available if version(release["tag_name"])[:2] == version(peer)[:2]]
    if not compatible:
        raise ValueError(f"No {component} release compatible with peer {peer}")
    latest = max(compatible, key=lambda release: version(release["tag_name"]))
    if version(latest["tag_name"]) < version(current):
        raise ValueError(f"Refusing to downgrade {component} {current}")
    previous = next((release for release in available if version(release["tag_name"]) == version(current)), None)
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
        upstream = baseline if previous["tag_name"] == latest["tag_name"] else asset(repository, latest, upstream_filename)
        remote = documents(upstream)
        pin_upstream(base, local, remote)
        # Version-only label changes must not restore intentionally omitted resources.
        for identity in base.keys() - local.keys():
            if identity in remote:
                labels = remote[identity].get("metadata", {}).get("labels", {})
                upstream_version = labels.get("app.kubernetes.io/version")
                if upstream_version == ".".join(map(str, version(latest["tag_name"]))):
                    labels["app.kubernetes.io/version"] = current
                    if remote[identity] != base[identity]:
                        labels["app.kubernetes.io/version"] = upstream_version
        merged = merge(base, local, remote, local_path)
        for parent, key in images(merged):
            if not re.search(r"@sha256:[0-9a-f]{64}$", parent[key]):
                raise ValueError(f"Mutable merged image: {parent[key]}")
        if merged != local:
            (candidate / local_path).write_text(format_manifests(original, merged))
            changed.append(local_path)
            old_envoy = {parent[key] for parent, key in images(local) if "envoyproxy/envoy@" in parent[key]}
            new_envoy = {parent[key] for parent, key in images(merged) if "envoyproxy/envoy@" in parent[key]}
            if old_envoy != new_envoy:
                envoy_changes.append(f"Envoy {', '.join(sorted(old_envoy))} -> {', '.join(sorted(new_envoy))}")
    report = (
        f"{component} {current} -> {latest['tag_name']} ({', '.join(changed)})"
        if changed
        else f"{component} {current} is current on compatible line (peer {peer})"
    )
    newest = max(available, key=lambda release: version(release["tag_name"]))
    if version(newest["tag_name"]) > version(latest["tag_name"]):
        report += f"; blocked {newest['tag_name']}: requires coordinated Serving/Kourier upgrade"
    return "; ".join([report, *envoy_changes])


def update_cnpg(candidate: pathlib.Path) -> str:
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
            "helm",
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
    result = subprocess.run(["helm", "show", "chart", str(upstream)], check=True, capture_output=True, text=True)
    downloaded = yaml.safe_load(result.stdout)
    if downloaded["version"] != release["version"] or str(downloaded["appVersion"]) != app_version:
        raise ValueError("Downloaded chart has unexpected version or appVersion")
    for archive in (candidate / "charts").glob("cloudnative-pg-*.tgz"):
        archive.unlink()
    shutil.copyfile(upstream, candidate / "charts" / upstream.name)
    return f"CloudNativePG chart {current[2]} -> {release['version']}, operator {tag}"


def validate(candidate: pathlib.Path) -> None:
    """Validate a self-contained chart before publishing staged files."""
    subprocess.run(["helm", "lint", str(candidate), "--values", "dev/values.yaml"], check=True)
    result = subprocess.run(
        [
            "helm",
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
            "helm",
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
    subprocess.run(["helm", "package", str(candidate), "--destination", str(candidate.parent)], check=True)


def run(component: str) -> None:
    """Stage every change and publish only after all validation succeeds."""
    with tempfile.TemporaryDirectory() as directory:
        candidate = pathlib.Path(directory) / "chart"
        shutil.copytree(CHART, candidate)
        if component == "cloudnative-pg":
            report = update_cnpg(candidate)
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
            validate(candidate)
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
