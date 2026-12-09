import json
import zipfile
import argparse
from pathlib import Path
from urllib.parse import urlsplit


def main() -> None:
    """Build a provider package using shared LongLink assets."""
    parser = argparse.ArgumentParser(description="Build a LongLink integration ZIP.")
    parser.add_argument("--provider", required=True, choices=["openai"], help="Integration provider.")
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
    provider = root / arguments.provider
    configuration = json.loads((provider / "mcp.json").read_text())
    endpoint = f"{arguments.url.rstrip('/')}/api/v1/mcp"
    server = configuration["mcpServers"]["longlink"]
    server["url"] = endpoint
    authentication = server["extensions"]["com.openai"]["auth"]
    authentication["authorizationUrl"] = f"{endpoint}/authorize"
    authentication["tokenUrl"] = f"{endpoint}/token"
    authentication["registrationUrl"] = f"{endpoint}/register"
    with zipfile.ZipFile(arguments.output, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        archive.write(provider / "plugin.json", "plugin.json")
        archive.writestr("mcp.json", json.dumps(configuration, indent=4) + "\n")
        archive.write(root / "assets/logo.svg", "assets/logo.svg")
        archive.write(root / "assets/logo-dark.svg", "assets/logo-dark.svg")


if __name__ == "__main__":
    main()
