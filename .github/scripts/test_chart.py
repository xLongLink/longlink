# ruff: noqa: PT009, PT027, S404
import json
import yaml
import chart
import shutil
import pathlib
import tempfile
import unittest
import subprocess
from unittest import mock


class ChartTests(unittest.TestCase):
    """Exercise selection, preservation, and staging without external services."""

    def test_release_filtering(self) -> None:
        """Discard draft, prerelease, and non-version releases."""
        payload = [
            {"tag_name": tag, "draft": draft, "prerelease": prerelease}
            for tag, draft, prerelease in (
                ("knative-v1.24.1", False, False),
                ("knative-v1.25.0-rc1", False, True),
                ("v1.25.0", True, False),
                ("nightly", False, False),
            )
        ]
        with mock.patch.object(chart, "download", return_value=json.dumps(payload).encode()):
            self.assertEqual([release["tag_name"] for release in chart.releases("knative/serving")], ["knative-v1.24.1"])

    def test_three_way_preserves_local_and_upstream_changes(self) -> None:
        """Retain overrides while accepting unrelated fields and resources."""
        base = {"deployment": {"image": "old", "replicas": 1}, "namespace": {"name": "serving"}}
        local = {"deployment": {"image": "old", "replicas": 2}}
        remote = {"deployment": {"image": "new", "replicas": 1}, "namespace": {"name": "serving"}, "new": {"enabled": True}}
        self.assertEqual(chart.merge(base, local, remote), {"deployment": {"image": "new", "replicas": 2}, "new": {"enabled": True}})

    def test_named_container_merge(self) -> None:
        """Allow upstream image changes beside local container resources."""
        base = [{"name": "controller", "image": "old", "resources": {"cpu": "1"}}]
        local = [{"name": "controller", "image": "old", "resources": {"cpu": "2"}}]
        remote = [{"name": "controller", "image": "new", "resources": {"cpu": "1"}}]
        self.assertEqual(chart.merge(base, local, remote), [{"name": "controller", "image": "new", "resources": {"cpu": "2"}}])

    def test_conflicting_edit_and_deleted_resource_fail(self) -> None:
        """Never silently replace local edits or upstream-modified removals."""
        with self.assertRaisesRegex(ValueError, "Conflicting"):
            chart.merge({"image": "old"}, {"image": "local"}, {"image": "upstream"})
        with self.assertRaisesRegex(ValueError, "Conflicting"):
            chart.merge({"namespace": {"label": "old"}}, {}, {"namespace": {"label": "new"}})

    def test_untrusted_sources_rejected_before_download(self) -> None:
        """Reject untrusted release assets and malformed image repositories."""

        # Arrange.
        release = {"tag_name": "v1.24.0", "assets": [{"name": "kourier.yaml", "browser_download_url": "https://evil.test/kourier.yaml"}]}
        repositories = (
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
        )

        # Act and assert.
        with mock.patch.object(chart, "download") as download:
            with self.assertRaisesRegex(ValueError, "Missing trusted"):
                chart.asset("knative-extensions/net-kourier", release, "kourier.yaml")
            for repository in repositories:
                with self.subTest(repository=repository), self.assertRaises(ValueError):
                    chart.image_digest(repository, "1.0.0")
            download.assert_not_called()

    def test_multiarch_digest_rejects_single_arch(self) -> None:
        """Reject image manifests that cannot run on both supported architectures."""
        with mock.patch.object(chart, "download", side_effect=[b'{"token": "token"}', b'{"schemaVersion": 2}']):
            with self.assertRaisesRegex(ValueError, "amd64/arm64"):
                chart.image_digest("envoyproxy/envoy", "v1.37-latest")

    def test_download_timeout_and_token_scope(self) -> None:
        """Send GitHub tokens only for explicit API requests with a timeout."""
        response = mock.MagicMock()
        response.__enter__.return_value.read.return_value = b"payload"
        with (
            mock.patch.dict(chart.os.environ, {"GH_TOKEN": "secret"}),
            mock.patch.object(chart.urllib.request, "urlopen", return_value=response) as opened,
        ):
            chart.download("https://api.github.com/repos/knative/serving/releases", api=True)
            self.assertEqual(opened.call_args.args[0].get_header("Authorization"), "Bearer secret")
            self.assertEqual(opened.call_args.kwargs["timeout"], 60)
            chart.download("https://github.com/knative/serving/releases/download/v1.24.0/serving-core.yaml")
            self.assertIsNone(opened.call_args.args[0].get_header("Authorization"))
            with self.assertRaisesRegex(ValueError, "GitHub authentication"):
                chart.download("https://evil.test/asset", api=True)

    def test_same_release_asset_reuse_preserves_envoy_refresh(self) -> None:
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
                self.assertEqual(manifest.read_text(), original)
                updated = yaml.safe_load((candidate / "files/kourier.yaml").read_text())
                image = updated["spec"]["containers"][0]["image"]
                self.assertRegex(image, r"^docker\.io/envoyproxy/envoy@sha256:[a-f0-9]{64}$")
                self.assertNotEqual(image, f"docker.io/envoyproxy/envoy@sha256:{'a' * 64}")
                self.assertIn(f"Envoy docker.io/envoyproxy/envoy@sha256:{'a' * 64} -> ", report)
                asset_url = "https://github.com/knative-extensions/net-kourier/releases/download/knative-v1.24.0/kourier.yaml"
                self.assertEqual(sum(call.args[0] == asset_url for call in download.call_args_list), 1)

    def test_stack_failure_leaves_both_components_unchanged(self) -> None:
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

            for failure in ("kourier", "validation"):

                def download(url: str, *, api: bool = False, failure: str = failure) -> bytes:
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
                    self.subTest(failure=failure),
                    mock.patch.object(chart, "CHART", root),
                    mock.patch.object(chart, "download", side_effect=download),
                    mock.patch.object(chart.subprocess, "run", side_effect=subprocess.CalledProcessError(1, "helm")) as command,
                ):
                    # Act.
                    expected_error = OSError if failure == "kourier" else subprocess.CalledProcessError
                    with self.assertRaises(expected_error):
                        chart.run("knative-stack")

                    # Assert.
                    for path in paths:
                        self.assertEqual((root / path).read_text(), original)
                    self.assertEqual(command.call_count, int(failure == "validation"))

    def test_envoy_refresh_on_unchanged_upstream_release(self) -> None:
        """Replace the previous Envoy pin using the upstream-supported image tag."""

        # Arrange.
        old = f"docker.io/envoyproxy/envoy@sha256:{'a' * 64}"
        base = {"image": "docker.io/envoyproxy/envoy:v1.37-latest"}
        local = {"image": old}
        remote = {"image": "docker.io/envoyproxy/envoy:v1.37-latest"}
        payloads = [{"token": "token"}, {"manifests": [{"platform": {"architecture": "amd64"}}, {"platform": {"architecture": "arm64"}}]}]

        # Act.
        with mock.patch.object(chart, "download", side_effect=[json.dumps(payload).encode() for payload in payloads]):
            chart.pin_upstream(base, local, remote)

        # Assert.
        self.assertEqual(base["image"], old)
        self.assertNotEqual(remote["image"], old)
        self.assertEqual(chart.merge(base, local, remote)["image"], remote["image"])

    def test_peer_minor_line_limits_release_selection(self) -> None:
        """Do not upgrade Serving independently to an incompatible Kourier minor."""

        # Arrange.
        with tempfile.TemporaryDirectory() as directory:
            root = pathlib.Path(directory)
            (root / "files").mkdir()
            (root / "files/serving.yaml").write_text("app.kubernetes.io/version: 1.24.0\n")
            (root / "files/kourier.yaml").write_text("app.kubernetes.io/version: 1.24.0\n")
            response = [{"tag_name": "v1.25.0", "draft": False, "prerelease": False}]

            # Act and assert.
            with mock.patch.object(chart, "CHART", root), mock.patch.object(chart, "download", return_value=json.dumps(response).encode()):
                with self.assertRaisesRegex(ValueError, "compatible with peer 1.24.0"):
                    chart.update_manifests("knative", root)

    def test_complete_serving_refresh_preserves_omissions_and_crd_annotation(self) -> None:
        """Refresh both release assets without restoring omitted namespaces or dropping Helm policy."""

        # Arrange.
        old_core = """apiVersion: v1
kind: Namespace
metadata:
    labels:
        app.kubernetes.io/version: 1.24.0
    name: serving
---
apiVersion: v1
data:
    _example: |
        # Retain this example.
        quoted: "value → retained"

        nested:
          enabled: true
    ingress: upstream
    setting: old
kind: ConfigMap
metadata:
    labels:
        app.kubernetes.io/version: 1.24.0
    name: config
"""
        local_core = old_core.split("---\n")[1].replace("ingress: upstream", "ingress: kourier")
        new_core = old_core.replace("1.24.0", "1.24.1").replace("setting: old", "setting: new")
        new_core = new_core.replace(
            "    labels:\n        app.kubernetes.io/version: 1.24.1\n    name: config",
            "    name: config\n    labels:\n        app.kubernetes.io/version: 1.24.1",
        ).replace("    ingress: upstream\n    setting: new", "    setting: new\n    ingress: upstream")
        old_crd = """apiVersion: apiextensions.k8s.io/v1
kind: CustomResourceDefinition
metadata:
    name: services.example.com
spec:
    version: old
    versions:
        - name: v1
          schema:
              openAPIV3Schema:
                  description: |-
                      First line.

                      Last line without a trailing newline.
                  enum:
                      - first
                      - second
                  properties:
                      obsolete:
                          type: string
                      retained:
                          type: integer
                  required:
                      - obsolete
                  title: "Keep these quotes."
                  x-folded: >-
                      Keep this folded
                      description and  double spaces.
                  x-plain: Keep this long plain description wrapped exactly here with  double spaces
                      and its continuation unchanged.
                  x-quoted: 'Keep single quotes too.'
"""
        local_crd = old_crd.replace("    name:", "    annotations:\n        helm.sh/resource-policy: keep\n    name:")
        new_crd = (
            old_crd.replace("version: old", "version: new")
            .replace("obsolete:", "added:")
            .replace("- obsolete", "- added\n                      - retained")
        )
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
            core_text = (candidate / "files/serving.yaml").read_text()
            crd_text = (candidate / "crds/serving-crds.yaml").read_text()
            self.assertEqual(core_text, local_core.replace("1.24.0", "1.24.1").replace("setting: old", "setting: new"))
            self.assertEqual(
                crd_text,
                local_crd.replace("version: old", "version: new")
                .replace("obsolete:", "added:")
                .replace("- obsolete", "- added\n                      - retained"),
            )
            core = list(yaml.safe_load_all(core_text))
            self.assertEqual(len(core), 1)
            self.assertEqual(core[0]["data"]["ingress"], "kourier")
            self.assertEqual(core[0]["data"]["setting"], "new")
            self.assertEqual(
                core[0]["data"]["_example"], '# Retain this example.\nquoted: "value → retained"\n\nnested:\n  enabled: true\n'
            )
            self.assertEqual(core[0]["metadata"]["labels"]["app.kubernetes.io/version"], "1.24.1")
            crd = yaml.safe_load(crd_text)
            self.assertEqual(crd["metadata"]["annotations"]["helm.sh/resource-policy"], "keep")
            self.assertEqual(crd["spec"]["version"], "new")
            self.assertEqual(
                crd["spec"]["versions"][0]["schema"]["openAPIV3Schema"]["description"],
                "First line.\n\nLast line without a trailing newline.",
            )
            self.assertIn("knative-v1.24.1", report)
            self.assertIn("blocked knative-v1.25.0: requires coordinated Serving/Kourier upgrade", report)
            self.assertEqual((root / "files/serving.yaml").read_text(), local_core)

    def test_source_edits_add_and_remove_resources_without_changing_neighbors(self) -> None:
        """Keep empty documents and untouched resources exact while deleting and appending."""

        # Arrange.
        retained = 'apiVersion: v1\nkind: ConfigMap\nmetadata:\n    name: keep\ndata:\n    text: "Keep  these quotes."\n'
        removed = "apiVersion: v1\nkind: ConfigMap\nmetadata:\n    name: remove\n"
        leading = "---\n# Leading empty document.\n"
        middle = "---\n# Intermediate empty document.\n"
        trailing = "---\n# Trailing empty document.\n"
        original = leading + "---\n" + removed + "...\n" + middle + "---\n" + retained + "...\n" + trailing
        merged = chart.documents(retained)
        added = {"apiVersion": "v1", "kind": "ConfigMap", "metadata": {"name": "added"}, "data": {"enabled": "true"}}
        merged["v1/ConfigMap//added"] = added

        # Act.
        unchanged = chart.format_manifests(original, chart.documents(original))
        updated = chart.format_manifests(original, merged)

        # Assert.
        self.assertEqual(unchanged, original)
        self.assertTrue(updated.startswith(leading + middle + "---\n" + retained + "...\n" + trailing + "---\n"))
        self.assertEqual(chart.documents(updated), merged)

    def test_source_edits_replace_implicit_null_values(self) -> None:
        """Separate newly populated values from an existing colon without changing neighbors."""

        # Arrange.
        original = 'apiVersion: v1\nkind: ConfigMap\nmetadata:\n    name: config\ndata:\nnext: "Keep  these quotes."\n'
        replacements = (("hello", "hello"), ({"setting": "new"}, "{setting: new}"), (["one", "two"], "[one, two]"))
        for value, text in replacements:
            with self.subTest(value=value):
                merged = chart.documents(original)
                merged["v1/ConfigMap//config"]["data"] = value

                # Act.
                updated = chart.format_manifests(original, merged)

                # Assert.
                self.assertEqual(updated, original.replace("\ndata:\n", f"\ndata: {text}\n"))
                self.assertEqual(chart.documents(updated), merged)

    def test_source_edits_reject_semantic_mismatch(self) -> None:
        """Reject malformed source-edit output rather than silently publishing it."""

        # Arrange.
        original = "apiVersion: v1\nkind: ConfigMap\nmetadata:\n    name: config\ndata:\n    setting: old\n"
        merged = chart.documents(original.replace("setting: old", "setting: new"))

        # Act and assert.
        with mock.patch.object(chart.yaml, "serialize", return_value="'wrong'\n"):
            with self.assertRaisesRegex(ValueError, "do not match the merged"):
                chart.format_manifests(original, merged)

    def test_reports_blocked_new_release_line_when_compatible_version_is_current(self) -> None:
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
            self.assertIn("/knative-v1.24.0/kourier.yaml", url)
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
            self.assertIn("current on compatible line", report)
            self.assertIn("blocked knative-v2.0.0: requires coordinated Serving/Kourier upgrade", report)
            self.assertEqual((root / "files/kourier.yaml").read_text(), manifest)


if __name__ == "__main__":
    unittest.main()
