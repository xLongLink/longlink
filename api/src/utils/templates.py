import yaml
from string import Template
from typing import Any
from importlib.resources.abc import Traversable


def readyml_list(template_path: Traversable, **context: object) -> list[dict[str, Any]]:
    """Render one YAML template file into a manifest list.

    Returns:
        The rendered YAML documents as manifest mappings.

    Raises:
        ValueError: If a rendered document is not a string-keyed mapping or the template contains no nonempty documents.

    """
    docs: list[dict[str, Any]] = []

    # Parse each non-empty rendered YAML document separately.
    for document in yaml.safe_load_all(Template(template_path.read_text(encoding="utf-8")).substitute(**context)):
        if document is None:
            continue

        # Manifests must render as mapping documents.
        if not isinstance(document, dict) or not all(isinstance(key, str) for key in document):
            msg = "Rendered YAML templates must contain mapping documents"
            raise ValueError(msg)

        docs.append(document)

    # Reject templates that only render empty documents.
    if not docs:
        msg = "Rendered YAML template did not contain any documents"
        raise ValueError(msg)

    return docs
