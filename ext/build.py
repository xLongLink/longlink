import json
import zipfile
import argparse
from pathlib import Path
from urllib.parse import urlsplit


def main() -> None:
    """Build the portable OpenAI/Cursor package for a LongLink installation."""

    parser = argparse.ArgumentParser(description="Build the LongLink Agent Plugins ZIP.")
    parser.add_argument("--url", default="https://www.longlink.dev", help="Public LongLink origin.")
    parser.add_argument("--output", required=True, type=Path, help="Destination ZIP path.")
    arguments = parser.parse_args()
    origin = urlsplit(arguments.url)
    if (
        not origin.hostname
        or origin.username is not None
        or origin.password is not None
        or origin.path not in {"", "/"}
        or origin.query
        or origin.fragment
        or (origin.scheme != "https" and not (origin.scheme == "http" and origin.hostname in {"localhost", "127.0.0.1", "::1"}))
    ):
        parser.error("--url must be an HTTPS origin or loopback HTTP origin")
    root = Path(__file__).resolve().parent
    configuration = json.loads((root / "mcp.json").read_text())
    configuration["mcpServers"]["longlink"]["url"] = f"{arguments.url.rstrip('/')}/api/v1/mcp"
    with zipfile.ZipFile(arguments.output, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        archive.write(root / "plugin.json", "plugin.json")
        archive.writestr("mcp.json", json.dumps(configuration, indent=4) + "\n")
        archive.write(root / "assets/logo.svg", "assets/logo.svg")
        archive.write(root / "assets/logo-dark.svg", "assets/logo-dark.svg")


if __name__ == "__main__":
    main()
