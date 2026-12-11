# ruff: noqa: S404
import io
import re
import json
import yaml
import chart
import pytest
import shutil
import pathlib
import tempfile
import subprocess
from http import HTTPStatus
from unittest import mock
from http.client import HTTPResponse
from email.message import Message


def test_release_filtering() -> None:
    """Discard draft, prerelease, and non-version releases."""
    # Arrange.
    payload = [
        {"tag_name": tag, "draft": draft, "prerelease": prerelease}
        for tag, draft, prerelease in (
            ("knative-v1.24.1", False, False),
            ("knative-v1.25.0-rc1", False, True),
            ("v1.25.0", True, False),
            ("nightly", False, False),
        )
    ]

    # Act.
    with mock.patch.object(chart, "download", return_value=json.dumps(payload).encode()):
        releases = chart.releases("knative/serving")

    # Assert.
    assert [release.tag_name for release in releases] == ["knative-v1.24.1"]


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("draft", "false"),
        ("tag_name", 123),
        ("assets", None),
        ("assets", [{"name": "serving.yaml", "browser_download_url": 123}]),
    ],
)
def test_release_metadata_rejected_before_selection(field: str, value: object) -> None:
    """Reject malformed release fields instead of silently selecting or skipping them."""
    # Arrange
    release = {"tag_name": "v1.24.1", "draft": False, "prerelease": False, field: value}
    response = json.dumps([release]).encode()

    # Act and assert
    with (
        mock.patch.object(chart, "download", return_value=response),
        pytest.raises(TypeError, match="Invalid GitHub release"),
    ):
        chart.releases("knative/serving")


@pytest.mark.parametrize(
    ("payload", "error", "message"),
    [
        ("apiVersion: v1\nkind: ConfigMap\nmetadata: {}\n", ValueError, "requires apiVersion, kind, and metadata.name"),
        ("apiVersion: v1\nkind: ConfigMap\nmetadata: null\n", TypeError, "metadata must be an object"),
        ("apiVersion: v1\nkind: ConfigMap\nmetadata: {name: ''}\n", ValueError, "must not be empty"),
        ("apiVersion: v1\nkind: ConfigMap\nmetadata: {name: 123}\n", TypeError, "identity fields must be strings"),
        ("apiVersion: v1\nkind: ConfigMap\nmetadata: {name: config}\ndata: {1: value}\n", TypeError, "keys must be strings"),
        ("apiVersion: v1\nkind: ConfigMap\nmetadata: {name: config}\ndata: &data {self: *data}\n", ValueError, "Cyclic"),
    ],
)
def test_invalid_manifest_rejected_during_parsing(payload: str, error: type[Exception], message: str) -> None:
    """Reject malformed resource identities and non-JSON YAML values during parsing."""
    # Act and assert
    with pytest.raises(error, match=message):
        chart.documents(payload)


def test_merge_preserves_null_and_independent_upstream_addition_after_removal() -> None:
    """Distinguish an explicit null from a deleted key while accepting upstream additions."""
    # Arrange
    base: chart.Manifest = {"keep": "old", "remove": "old"}
    local: chart.Manifest = {"keep": None}
    remote: chart.Manifest = {"keep": "old", "remove": "old", "added": "new"}

    # Act
    merged = chart.merge(base, local, remote)

    # Assert
    assert merged == {"keep": None, "added": "new"}


def test_release_merge_preserves_omissions_without_rewriting_upstream() -> None:
    """Keep local removals without changing the caller's upstream version labels."""
    # Arrange
    baseline = "apiVersion: v1\nkind: Namespace\nmetadata:\n  name: serving\n  labels:\n    app.kubernetes.io/version: 1.24.0\n"
    upstream = baseline.replace("1.24.0", "1.24.1")
    base = chart.documents(baseline)
    remote = chart.documents(upstream)

    # Act
    merged = chart.merge_manifests(base, {}, remote, "1.24.0", "knative-v1.24.1")

    # Assert
    assert merged == {}
    assert remote == chart.documents(upstream)


def test_three_way_preserves_local_and_upstream_changes() -> None:
    """Retain overrides while accepting unrelated fields and resources."""
    # Arrange.
    base: chart.Manifest = {"deployment": {"image": "old", "replicas": 1}, "namespace": {"name": "serving"}}
    local: chart.Manifest = {"deployment": {"image": "old", "replicas": 2}}
    remote: chart.Manifest = {"deployment": {"image": "new", "replicas": 1}, "namespace": {"name": "serving"}, "new": {"enabled": True}}

    # Act.
    merged = chart.merge(base, local, remote)

    # Assert.
    assert merged == {"deployment": {"image": "new", "replicas": 2}, "new": {"enabled": True}}


def test_named_container_merge() -> None:
    """Allow upstream image changes beside local container resources."""
    # Arrange.
    base: list[chart.ManifestValue] = [{"name": "controller", "image": "old", "resources": {"cpu": "1"}}]
    local: list[chart.ManifestValue] = [{"name": "controller", "image": "old", "resources": {"cpu": "2"}}]
    remote: list[chart.ManifestValue] = [{"name": "controller", "image": "new", "resources": {"cpu": "1"}}]

    # Act.
    merged = chart.merge(base, local, remote)

    # Assert.
    assert merged == [{"name": "controller", "image": "new", "resources": {"cpu": "2"}}]


@pytest.mark.parametrize(
    ("base", "local", "remote"),
    [
        ({"image": "old"}, {"image": "local"}, {"image": "upstream"}),
        ({"namespace": {"label": "old"}}, {}, {"namespace": {"label": "new"}}),
    ],
)
def test_conflicting_edit_and_deleted_resource_fail(base: chart.Manifest, local: chart.Manifest, remote: chart.Manifest) -> None:
    """Never silently replace local edits or upstream-modified removals."""
    # Act and assert.
    with pytest.raises(ValueError, match="Conflicting"):
        chart.merge(base, local, remote)


def test_untrusted_asset_rejected_before_download() -> None:
    """Reject release assets outside the trusted repository."""
    # Arrange.
    release = chart.Release(
        tag_name="v1.24.0",
        draft=False,
        prerelease=False,
        assets=(chart.ReleaseAsset(name="kourier.yaml", browser_download_url="https://evil.test/kourier.yaml"),),
    )

    # Act and assert.
    with mock.patch.object(chart, "download") as download:
        with pytest.raises(ValueError, match="Missing trusted"):
            chart.asset("knative-extensions/net-kourier", release, "kourier.yaml")
        download.assert_not_called()


@pytest.mark.parametrize(
    "repository",
    [
        "registry.k8s.io.evil.test/image",
        "ghcr.io.evil.test/image",
        "registry.k8s.io@evil.test/image",
        "ghcr.io@evil.test/image",
        "user@ghcr.io/image",
        "ghcr.io:443/image",
        "ghcr.io:/image",
        "https://ghcr.io/image",
        "//ghcr.io/image",
        "ghcr.io",
        "ghcr.io/",
        "ghcr.io/../image",
        "ghcr.io//image",
        "ghcr.io/image?scope=other",
        "ghcr.io/image#fragment",
        "ghcr.io/image?",
        "ghcr.io/image#",
        "ghcr.io\\@evil.test/image",
        "ghcr.io/\nimage",
        "envoyproxy/envoy/../../image",
        "envoyproxy/other",
        "ghcr.io/cloudnative-pg/other",
        "docker.io/envoyproxy/envoy",
        "ghcr.io/cloudnative-pg/cloudnative-pg?scope=other",
        "envoyproxy/envoy\n",
    ],
)
def test_untrusted_image_rejected_before_download(repository: str) -> None:
    """Reject malformed or untrusted image repositories before network access."""
    # Act and assert.
    with mock.patch.object(chart, "download") as download:
        with pytest.raises(ValueError, match="Unsupported image repository"):
            chart.image_digest(repository, "1.0.0")
        download.assert_not_called()


def test_multiarch_digest_rejects_single_arch() -> None:
    """Reject image manifests that cannot run on both supported architectures."""
    # Act and assert.
    with (
        mock.patch.object(chart, "download", side_effect=[b'{"token": "token"}', b'{"schemaVersion": 2}']),
        pytest.raises(ValueError, match="amd64/arm64"),
    ):
        chart.image_digest("envoyproxy/envoy", "v1.37-latest")


def test_download_timeout_and_token_scope() -> None:
    """Send GitHub tokens only for explicit API requests with a timeout."""
    # Arrange.
    response = mock.MagicMock()
    response.__enter__.return_value.read.return_value = b"payload"
    opener = mock.Mock()
    opener.open.return_value = response
    with (
        mock.patch.dict(chart.os.environ, {"GH_TOKEN": "secret"}),
        mock.patch.object(chart.urllib.request, "build_opener", return_value=opener),
    ):
        # Act and assert.
        chart.download("https://api.github.com/repos/knative/serving/releases", api=True)
        assert opener.open.call_args.args[0].get_header("Authorization") == "Bearer secret"
        assert opener.open.call_args.kwargs["timeout"] == 60
        chart.download("https://github.com/knative/serving/releases/download/v1.24.0/serving-core.yaml")
        assert opener.open.call_args.args[0].get_header("Authorization") is None
        with pytest.raises(ValueError, match="GitHub authentication"):
            chart.download("https://evil.test/asset", api=True)


@pytest.mark.parametrize(
    ("target", "expected_authorization"),
    [
        ("/next", "Bearer dummy-token"),
        ("https://api.github.com:443/next", "Bearer dummy-token"),
        ("https://downloads.example/asset", None),
        ("https://api.github.com:8443/asset", None),
    ],
)
def test_download_keeps_credentials_within_origin(target: str, expected_authorization: str | None) -> None:
    """Follow HTTPS redirects while limiting credentials to their original origin."""
    # Arrange
    requests: list[chart.urllib.request.Request] = []

    def transport(_handler: chart.urllib.request.HTTPSHandler, request: chart.urllib.request.Request) -> mock.MagicMock:
        """Serve redirects at the HTTP transport boundary."""
        requests.append(request)
        headers = Message()
        if len(requests) == 1:
            headers["Location"] = target
        response = mock.MagicMock(spec=HTTPResponse)
        response.code = HTTPStatus.FOUND if len(requests) == 1 else HTTPStatus.OK
        response.msg = HTTPStatus(response.code).phrase
        response.headers = headers
        response.info.return_value = headers
        response.read.side_effect = io.BytesIO(b"payload").read
        response.__enter__.return_value = response
        return response

    # Act
    with (
        mock.patch.dict(chart.os.environ, {"GH_TOKEN": "dummy-token"}),
        mock.patch.object(chart.urllib.request.HTTPSHandler, "https_open", autospec=True, side_effect=transport),
    ):
        payload = chart.download("https://api.github.com/start", api=True)

    # Assert
    assert payload == b"payload"
    assert len(requests) == 2
    assert requests[0].get_header("Authorization") == "Bearer dummy-token"
    assert requests[1].get_header("Authorization") == expected_authorization


@pytest.mark.parametrize("target", ["http://downloads.example/asset", "https://user:password@downloads.example/asset"])
def test_download_rejects_unsafe_redirect_before_contacting_destination(target: str) -> None:
    """Reject a redirect before another host can receive the authenticated request."""
    # Arrange
    headers = Message()
    headers["Location"] = target
    response = mock.MagicMock(spec=HTTPResponse)
    response.code = HTTPStatus.FOUND
    response.msg = HTTPStatus.FOUND.phrase
    response.info.return_value = headers
    response.headers = headers
    body = io.BytesIO(b"redirect body")
    response.read.side_effect = body.read
    response.close.side_effect = body.close

    # Act and assert
    with (
        mock.patch.dict(chart.os.environ, {"GH_TOKEN": "dummy-token"}),
        mock.patch.object(chart.urllib.request.HTTPSHandler, "https_open", return_value=response) as transport,
        mock.patch.object(
            chart.urllib.request.HTTPHandler,
            "http_open",
            side_effect=AssertionError("Unsafe HTTP redirect was followed"),
        ) as http_transport,
        pytest.raises(ValueError, match="Unsafe download URL"),
    ):
        chart.download("https://api.github.com/start", api=True)
    assert transport.call_count == 1
    http_transport.assert_not_called()
    assert body.closed


def test_same_release_asset_reuse_preserves_envoy_refresh() -> None:
    """Fetch once but merge independent baseline and upstream documents."""
    # Arrange.
    with tempfile.TemporaryDirectory() as directory:
        root = pathlib.Path(directory) / "chart"
        (root / "files").mkdir(parents=True)
        upstream = (
            "apiVersion: v1\nkind: Pod\nmetadata:\n  name: envoy\n"
            "  labels:\n    app.kubernetes.io/version: 1.24.0\n"
            "spec:\n  containers:\n  - name: envoy\n    image: docker.io/envoyproxy/envoy:v1.37-latest\n"
        )
        manifest = root / "files/kourier.yaml"
        original = upstream.replace(":v1.37-latest", f"@sha256:{'a' * 64}")
        manifest.write_text(original)
        (root / "files/serving.yaml").write_text(original)
        responses = [
            json.dumps(
                [
                    {
                        "tag_name": "knative-v1.24.0",
                        "draft": False,
                        "prerelease": False,
                        "assets": [
                            {
                                "name": "kourier.yaml",
                                "browser_download_url": "https://github.com/knative-extensions/net-kourier/releases/download/knative-v1.24.0/kourier.yaml",
                            }
                        ],
                    }
                ]
            ).encode(),
            upstream.encode(),
            b'{"token": "token"}',
            b'{"manifests": [{"platform": {"architecture": "amd64"}}, {"platform": {"architecture": "arm64"}}]}',
        ]
        candidate = pathlib.Path(directory) / "candidate"
        shutil.copytree(root, candidate)
        with mock.patch.object(chart, "CHART", root), mock.patch.object(chart, "download", side_effect=responses) as download:
            # Act.
            report = chart.update_manifests("kourier", candidate)

            # Assert.
            assert manifest.read_text() == original
            updated = yaml.safe_load((candidate / "files/kourier.yaml").read_text())
            image = updated["spec"]["containers"][0]["image"]
            assert re.search(r"^docker\.io/envoyproxy/envoy@sha256:[a-f0-9]{64}$", image)
            assert image != f"docker.io/envoyproxy/envoy@sha256:{'a' * 64}"
            assert f"Envoy docker.io/envoyproxy/envoy@sha256:{'a' * 64} -> " in report
            asset_url = "https://github.com/knative-extensions/net-kourier/releases/download/knative-v1.24.0/kourier.yaml"
            assert sum(call.args[0] == asset_url for call in download.call_args_list) == 1


@pytest.mark.parametrize("failure", ["kourier", "validation"])
def test_stack_failure_leaves_both_components_unchanged(failure: str) -> None:
    """Publish neither component if Kourier download or Helm validation fails."""
    # Arrange.
    with tempfile.TemporaryDirectory() as directory:
        root = pathlib.Path(directory) / "chart"
        (root / "files").mkdir(parents=True)
        (root / "crds").mkdir()
        original = "apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: config\n  labels:\n    app.kubernetes.io/version: 1.24.0\n"
        paths = ("files/kourier.yaml", "files/serving.yaml", "crds/serving-crds.yaml")
        for path in paths:
            (root / path).write_text(original)

        def download(url: str, *, api: bool = False) -> bytes:
            """Provide real manifest merges and fail only external boundaries."""
            repository = "knative/serving" if "knative/serving/" in url else "knative-extensions/net-kourier"
            if failure == "kourier" and repository == "knative-extensions/net-kourier":
                raise OSError("Kourier download failed")
            if not api:
                return original.replace("1.24.0", "1.24.1").encode() if "/knative-v1.24.1/" in url else original.encode()
            filenames = ("serving-core.yaml", "serving-crds.yaml") if repository == "knative/serving" else ("kourier.yaml",)
            return json.dumps(
                [
                    {
                        "tag_name": tag,
                        "draft": False,
                        "prerelease": False,
                        "assets": [
                            {
                                "name": filename,
                                "browser_download_url": f"https://github.com/{repository}/releases/download/{tag}/{filename}",
                            }
                            for filename in filenames
                        ],
                    }
                    for tag in ("knative-v1.24.0", "knative-v1.24.1")
                ]
            ).encode()

        with (
            mock.patch.object(chart, "CHART", root),
            mock.patch.object(chart.shutil, "which", return_value="/usr/bin/helm"),
            mock.patch.object(chart, "download", side_effect=download),
            mock.patch.object(chart.subprocess, "run", side_effect=subprocess.CalledProcessError(1, "helm")) as command,
        ):
            # Act.
            expected_error = OSError if failure == "kourier" else subprocess.CalledProcessError
            with pytest.raises(expected_error):
                chart.run("knative-stack")

            # Assert.
            for path in paths:
                assert (root / path).read_text() == original
            assert command.call_count == int(failure == "validation")


def test_peer_minor_line_limits_release_selection() -> None:
    """Do not upgrade Serving independently to an incompatible Kourier minor."""
    # Arrange.
    with tempfile.TemporaryDirectory() as directory:
        root = pathlib.Path(directory)
        (root / "files").mkdir()
        (root / "files/serving.yaml").write_text("app.kubernetes.io/version: 1.24.0\n")
        (root / "files/kourier.yaml").write_text("app.kubernetes.io/version: 1.24.0\n")
        response = [{"tag_name": "v1.25.0", "draft": False, "prerelease": False}]

        # Act and assert.
        with (
            mock.patch.object(chart, "CHART", root),
            mock.patch.object(chart, "download", return_value=json.dumps(response).encode()),
            pytest.raises(ValueError, match=r"compatible with peer 1\.24\.0"),
        ):
            chart.update_manifests("knative", root)


def test_complete_serving_refresh_preserves_omissions_and_crd_annotation() -> None:
    """Refresh both release assets without restoring omitted namespaces or dropping Helm policy."""
    # Arrange.
    old_core = """apiVersion: v1
kind: Namespace
metadata:
  name: serving
  labels:
    app.kubernetes.io/version: 1.24.0
---
apiVersion: v1
kind: ConfigMap
metadata:
  name: config
  labels:
    app.kubernetes.io/version: 1.24.0
data:
  ingress: upstream
  setting: old
"""
    local_core = old_core.split("---\n")[1].replace("ingress: upstream", "ingress: kourier")
    new_core = old_core.replace("1.24.0", "1.24.1").replace("setting: old", "setting: new")
    old_crd = """apiVersion: apiextensions.k8s.io/v1
kind: CustomResourceDefinition
metadata:
  name: services.example.com
spec:
  version: old
"""
    local_crd = old_crd.replace("  name:", "  annotations:\n    helm.sh/resource-policy: keep\n  name:")
    new_crd = old_crd.replace("version: old", "version: new")
    upstream = {
        ("knative-v1.24.0", "serving-core.yaml"): old_core,
        ("knative-v1.24.1", "serving-core.yaml"): new_core,
        ("knative-v1.24.0", "serving-crds.yaml"): old_crd,
        ("knative-v1.24.1", "serving-crds.yaml"): new_crd,
    }
    release_list = [
        {
            "tag_name": tag,
            "draft": False,
            "prerelease": False,
            "assets": [
                {"name": filename, "browser_download_url": f"https://github.com/knative/serving/releases/download/{tag}/{filename}"}
                for filename in ("serving-core.yaml", "serving-crds.yaml")
            ],
        }
        for tag in ("knative-v1.24.0", "knative-v1.24.1", "knative-v1.25.0")
    ]

    def download(url: str, *, api: bool = False) -> bytes:
        """Emulate only upstream network responses."""
        if api:
            return json.dumps(release_list).encode()
        tag, filename = url.rsplit("/", 2)[1:]
        return upstream[tag, filename].encode()

    with tempfile.TemporaryDirectory() as directory:
        root = pathlib.Path(directory) / "chart"
        (root / "files").mkdir(parents=True)
        (root / "crds").mkdir()
        (root / "files/serving.yaml").write_text(local_core)
        (root / "files/kourier.yaml").write_text("app.kubernetes.io/version: 1.24.0\n")
        (root / "crds/serving-crds.yaml").write_text(local_crd)
        candidate = pathlib.Path(directory) / "candidate"
        shutil.copytree(root, candidate)

        # Act.
        with mock.patch.object(chart, "CHART", root), mock.patch.object(chart, "download", side_effect=download):
            report = chart.update_manifests("knative", candidate)

        # Assert.
        core = list(yaml.safe_load_all((candidate / "files/serving.yaml").read_text()))
        assert len(core) == 1
        assert core[0]["data"] == {"ingress": "kourier", "setting": "new"}
        assert core[0]["metadata"]["labels"]["app.kubernetes.io/version"] == "1.24.1"
        crd = yaml.safe_load((candidate / "crds/serving-crds.yaml").read_text())
        assert crd["metadata"]["annotations"]["helm.sh/resource-policy"] == "keep"
        assert crd["spec"]["version"] == "new"
        assert "knative-v1.24.1" in report
        assert "blocked knative-v1.25.0: requires coordinated Serving/Kourier upgrade" in report
        assert (root / "files/serving.yaml").read_text() == local_core


def test_format_manifests_preserves_unchanged_content() -> None:
    """Change a value without reformatting quotes or multiline content."""
    # Arrange.
    original = """apiVersion: v1
kind: ConfigMap
metadata:
    name: config
data:
    setting: old
    quoted: "Keep  these quotes."
    example: |
        first line

        last line
"""
    merged = chart.documents(original.replace("setting: old", "setting: new"))

    # Act.
    updated = chart.format_manifests(original, merged)

    # Assert.
    assert updated == original.replace("setting: old", "setting: new")


def test_reports_blocked_new_release_line_when_compatible_version_is_current() -> None:
    """Report a newer incompatible release even when no safe update exists."""
    # Arrange.
    manifest = """apiVersion: v1
kind: ConfigMap
metadata:
  name: config
  labels:
    app.kubernetes.io/version: 1.24.0
"""
    release_list = [
        {
            "tag_name": tag,
            "draft": False,
            "prerelease": False,
            "assets": [
                {
                    "name": "kourier.yaml",
                    "browser_download_url": f"https://github.com/knative-extensions/net-kourier/releases/download/{tag}/kourier.yaml",
                }
            ],
        }
        for tag in ("knative-v1.24.0", "knative-v1.25.0", "knative-v2.0.0")
    ]

    def download(url: str, *, api: bool = False) -> bytes:
        """Serve current release assets and future release metadata."""
        if api:
            return json.dumps(release_list).encode()
        assert "/knative-v1.24.0/kourier.yaml" in url
        return manifest.encode()

    with tempfile.TemporaryDirectory() as directory:
        root = pathlib.Path(directory) / "chart"
        (root / "files").mkdir(parents=True)
        (root / "files/serving.yaml").write_text(manifest)
        (root / "files/kourier.yaml").write_text(manifest)

        # Act.
        with mock.patch.object(chart, "CHART", root), mock.patch.object(chart, "download", side_effect=download):
            report = chart.update_manifests("kourier", root)

        # Assert.
        assert "current on compatible line" in report
        assert "blocked knative-v2.0.0: requires coordinated Serving/Kourier upgrade" in report
        assert (root / "files/kourier.yaml").read_text() == manifest
