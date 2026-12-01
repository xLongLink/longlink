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
import subprocess
import urllib.parse
import urllib.request
from typing import Any

CHART = pathlib.Path("k8s/chart")
COMPONENTS = ("cloudnative-pg", "rustfs", "nginx", "knative", "kourier", "agnhost")
MISSING = object()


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
    """Resolve public registry authentication without Docker."""
    # Validate the authority and repository before requesting registry credentials.
    parsed = urllib.parse.urlsplit(f"//{repository}")
    if parsed.netloc != parsed.hostname or parsed.query or parsed.fragment or repository != f"{parsed.netloc}{parsed.path}":
        raise ValueError(f"Invalid image repository: {repository}")
    if parsed.hostname in ("registry.k8s.io", "ghcr.io"):
        host = parsed.hostname
        name = parsed.path.removeprefix("/")
    else:
        if "." in parsed.netloc:
            raise ValueError(f"Unsupported registry: {parsed.netloc}")
        host = "registry-1.docker.io"
        name = repository
    if not re.fullmatch(r"[a-z0-9]+(?:[._-][a-z0-9]+)*(?:/[a-z0-9]+(?:[._-][a-z0-9]+)*)*", name):
        raise ValueError(f"Invalid image repository: {repository}")
    if host == "registry.k8s.io":
        return repository, {}
    if "/" not in name:
        name = f"library/{name}"
    service = "ghcr.io" if host == "ghcr.io" else "registry.docker.io"
    endpoint = "https://ghcr.io/token" if host == "ghcr.io" else "https://auth.docker.io/token"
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


def image_tags(repository: str) -> list[str]:
    """Read published tags from a public registry."""
    target, headers = registry(repository)
    host, name = target.split("/", 1)
    # Registry tag listing without a page size returns the full public catalog.
    payload = json.loads(download(f"https://{host}/v2/{name}/tags/list", headers=headers))
    return payload["tags"]


def select_tag(component: str, tags: list[str], current: str) -> str:
    """Select stable tags without changing the NGINX mainline Alpine variant."""
    pattern = r"\d+\.\d+\.\d+"
    if component == "nginx":
        pattern += "-alpine"
    if component == "agnhost":
        pattern = r"\d+\.\d+"
    candidates = [tag for tag in tags if re.fullmatch(pattern, tag)]
    if component == "nginx":
        candidates = [tag for tag in candidates if int(tag.split(".")[1]) % 2 == 1]
    if not candidates:
        raise ValueError(f"No stable tags found for {component}")
    return max([current, *candidates], key=lambda tag: tuple(map(int, tag.removesuffix("-alpine").split("."))))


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
        base = documents(asset(repository, previous, upstream_filename))
        local = documents((CHART / local_path).read_text())
        remote = documents(asset(repository, latest, upstream_filename))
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
            (candidate / local_path).write_text(yaml.safe_dump_all(merged.values(), sort_keys=False, indent=4, width=140))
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


def update_image(component: str, candidate: pathlib.Path) -> str:
    """Refresh the selected stable image, including same-tag digest changes."""
    repositories = {"rustfs": "rustfs/rustfs", "nginx": "nginx", "agnhost": "registry.k8s.io/e2e-test-images/agnhost"}
    repository = repositories[component]
    path = pathlib.Path("tests/knative-service.yaml" if component == "agnhost" else "values.yaml")
    content = (CHART / path).read_text()
    if component == "agnhost":
        pattern = re.compile(r"(image: registry\.k8s\.io/e2e-test-images/agnhost:)([^\s'\"]+)")
    else:
        section = "storage" if component == "nginx" else "rustfs"
        pattern = re.compile(
            rf"(^{section}:\n    image:\n        repository: {re.escape(repository)}\n        tag: )([^\s'\"]+)", re.MULTILINE
        )
    match = pattern.search(content)
    if match is None:
        raise ValueError(f"Expected {component} image reference")
    current = match[2]
    tag = select_tag(component, image_tags(repository), current.split("@")[0])
    selected = f"{tag}@{image_digest(repository, tag)}"
    if current != selected:
        (candidate / path).write_text(pattern.sub(lambda found: found[1] + selected, content))
    return f"{component} {current} -> {selected}" if current != selected else f"{component} {current} is current"


def update_cnpg(candidate: pathlib.Path, *, check: bool) -> str:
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
    if not check:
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


def run(component: str, *, check: bool) -> None:
    """Stage every change and publish only after all validation succeeds."""
    with tempfile.TemporaryDirectory() as directory:
        candidate = pathlib.Path(directory) / "chart"
        shutil.copytree(CHART, candidate)
        if component == "cloudnative-pg":
            report = update_cnpg(candidate, check=check)
        elif component in ("knative", "kourier"):
            report = update_manifests(component, candidate)
        else:
            report = update_image(component, candidate)
        changed = [
            path
            for path in candidate.rglob("*")
            if path.is_file()
            and (
                not (CHART / path.relative_to(candidate)).exists()
                or path.read_bytes() != (CHART / path.relative_to(candidate)).read_bytes()
            )
        ]
        if changed and not check:
            validate(candidate)
            for path in changed:
                shutil.copyfile(path, CHART / path.relative_to(candidate))
            for archive in (CHART / "charts").glob("cloudnative-pg-*.tgz"):
                if not (candidate / "charts" / archive.name).exists():
                    archive.unlink()
        print(report)


def main() -> None:
    """Refresh one vendored component or report available updates."""
    parser = argparse.ArgumentParser(description="Refresh vendored Kubernetes dependencies.")
    parser.add_argument("--component", choices=COMPONENTS, default="cloudnative-pg")
    parser.add_argument("--check", action="store_true", help="Report updates without changing tracked files or invoking Helm.")
    arguments = parser.parse_args()
    run(arguments.component, check=arguments.check)


if __name__ == "__main__":
    main()
