import sys
import json
import pytest
import zipfile
import subprocess
from pathlib import Path

pytestmark = pytest.mark.no_db


def test_openai_package_uses_configured_origin(tmp_path: Path) -> None:
    """Keep remote MCP and OAuth on the selected installation in a standalone ZIP."""
    # Arrange
    builder = Path(__file__).resolve().parents[2] / "ext/build.py"
    output = tmp_path / "longlink.zip"

    # Act
    result = subprocess.run(
        [sys.executable, str(builder), "--provider", "openai", "--url", "https://longlink.example/", "--output", str(output)],
        cwd=tmp_path,
        capture_output=True,
        text=True,
        check=False,
    )

    # Assert
    assert result.returncode == 0, result.stderr
    with zipfile.ZipFile(output) as archive:
        manifest = json.loads(archive.read("plugin.json"))
        interface = manifest["extensions"]["com.openai"]["interface"]
        for field in ("logo", "logoDark", "composerIcon", "composerIconDark"):
            assert archive.read(interface[field].removeprefix("./"))
        configuration = json.loads(archive.read("mcp.json"))
    server = configuration["mcpServers"]["longlink"]
    assert server["url"] == "https://longlink.example/api/v1/mcp"
    authentication = server["extensions"]["com.openai"]["auth"]
    assert authentication["authorizationUrl"] == "https://longlink.example/api/v1/mcp/authorize"
    assert authentication["tokenUrl"] == "https://longlink.example/api/v1/mcp/token"
    assert authentication["registrationUrl"] == "https://longlink.example/api/v1/mcp/register"


@pytest.mark.parametrize(
    "arguments",
    [
        ["--provider", "../openai"],
        ["--provider", "cursor"],
        ["--provider", "openai", "--url", "https://user:secret@longlink.example"],
        ["--provider", "openai", "--url", "https://longlink.example/private"],
        ["--provider", "openai", "--url", "http://longlink.example"],
    ],
)
def test_invalid_configuration_preserves_output(tmp_path: Path, arguments: list[str]) -> None:
    """Reject unsupported providers and unsafe origins before changing an existing artifact."""
    # Arrange
    builder = Path(__file__).resolve().parents[2] / "ext/build.py"
    output = tmp_path / "longlink.zip"
    output.write_bytes(b"previous release")

    # Act
    result = subprocess.run(
        [sys.executable, str(builder), *arguments, "--output", str(output)], cwd=tmp_path, capture_output=True, text=True, check=False
    )

    # Assert
    assert result.returncode == 2
    assert output.read_bytes() == b"previous release"
