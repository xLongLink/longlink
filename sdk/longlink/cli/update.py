import sys
import importlib.metadata
from pathlib import Path
from longlink.cli import errors
from longlink.constants import ROOT


def update_command(*, folder: str = ".") -> None:
    """Update the managed LongLink instructions in a project's AGENTS.md.

    Raises
    ------
    errors.Error
        The target instructions file is missing or its managed-block markers are missing, duplicated, or reversed.

    """
    # Require an existing instruction file before updating its managed block.
    agents = Path(folder) / "AGENTS.md"
    if not agents.is_file():
        msg = f"Instructions file not found: {agents}"
        raise errors.Error(msg)
    content = agents.read_bytes().decode("utf-8")

    # Reject missing, duplicate, or reversed markers without modifying the file.
    start_marker = "<!-- LONGLINK:START -->"
    end_marker = "<!-- LONGLINK:END -->"
    if content.count(start_marker) != 1 or content.count(end_marker) != 1:
        msg = f"Expected one LongLink START and END marker in {agents}"
        raise errors.Error(msg)
    start = content.index(start_marker)
    end = content.index(end_marker)
    if end < start:
        msg = f"LongLink END marker precedes START marker in {agents}"
        raise errors.Error(msg)

    # Replace only the managed block, retaining all surrounding project instructions.
    template = (ROOT / ".static" / "new" / "AGENTS.md").read_text(encoding="utf-8")
    block = template[template.index(start_marker) : template.index(end_marker) + len(end_marker)]
    block = block.replace("<version>", importlib.metadata.version("longlink"))
    agents.write_bytes((content[:start] + block + content[end + len(end_marker) :]).encode("utf-8"))
    sys.stdout.write(f"Updated LongLink instructions in {agents}\n")
