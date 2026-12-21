import re
from typing import Literal
from pathlib import Path
from pydantic import Field, BaseModel
from dataclasses import dataclass
from longlink.identity import DevelopmentIdentity

STATIC_ROUTE_SEGMENT_PATTERN = re.compile(r"[A-Za-z0-9._~-]+")


class ViewRuntime(BaseModel):
    """Identify the complete UI runtime packaged with this SDK release."""

    # Content identity for the conventional packaged runtime assets.
    version: str = Field(pattern=r"^[a-f0-9]{64}$")
    modules: dict[str, str]


@dataclass(slots=True)
class ViewDefinition:
    """Describe a registered View."""

    path: str
    route: str
    width: Literal["wide", "compact"] | None = None


@dataclass(slots=True)
class ViewTab:
    """Declare an explicitly included navigation tab."""

    # Optional labels and icons override navigation inferred from the View.
    route: str
    label: str | None = None
    icon: str | None = None


@dataclass(slots=True)
class ViewManifest:
    """Declare the Solution's complete View catalog and its shared runtime."""

    views: list[ViewDefinition]
    runtime: ViewRuntime
    tabs: list[ViewTab] | None = None
    development_users: list[DevelopmentIdentity] | None = None

    def resolved_tabs(self) -> list[ViewTab]:
        """Resolve explicit navigation or derive top-level static tabs in catalog order.

        Returns
        -------
        list[ViewTab]
            Explicit tabs when supplied, otherwise non-root top-level static Views.

        """
        # Explicit selection replaces automatic navigation, including an empty selection.
        if self.tabs is not None:
            return self.tabs

        return [
            ViewTab(route=view.route) for view in self.views if view.route != "/" and "/" not in view.route[1:] and ":" not in view.route
        ]


def view_stem_route(view_stem: str) -> str:
    """Return the browser route pattern for one suffix-free view path.

    Returns
    -------
    str
        Absolute browser route with index segments omitted and bracket parameters converted.

    Raises
    ------
    ValueError
        The path is empty or contains unsafe static segments or invalid dynamic parameter names.

    """
    route_segments: list[str] = []

    # Empty file stems cannot provide either an endpoint or browser route.
    if not view_stem:
        msg = "View file routes must include a file name"
        raise ValueError(msg)

    # Convert filesystem route conventions into React Router-style route patterns.
    for segment in view_stem.split("/"):
        # Index segments map to the current route level.
        if segment == "index":
            continue

        # Bracketed segments define dynamic route parameters.
        if segment.startswith("[") and segment.endswith("]"):
            parameter_name = segment[1:-1].strip()

            # Dynamic route parameters must include a name.
            if not parameter_name:
                msg = "Dynamic View parameters cannot be empty"
                raise ValueError(msg)

            # Dynamic route parameters must be safe identifiers.
            if not parameter_name.isascii() or not parameter_name.isidentifier():
                msg = "Dynamic View parameters must be valid identifier names"
                raise ValueError(msg)

            route_segments.append(f":{parameter_name}")
            continue

        # Static routes must satisfy the web manifest's normalized path grammar.
        if segment in {".", ".."} or STATIC_ROUTE_SEGMENT_PATTERN.fullmatch(segment) is None:
            msg = "Static View route segments must use URL-safe file names"
            raise ValueError(msg)

        route_segments.append(segment)

    return f"/{'/'.join(route_segments)}"


def discover(views_directory: Path) -> list[tuple[ViewDefinition, bytes]]:
    """Discover and validate all Views before registering any route.

    Returns
    -------
    list[tuple[ViewDefinition, bytes]]
        Deterministically ordered View definitions paired with their startup JSX source bytes.

    Raises
    ------
    ValueError
        A View source is blank or its normalized browser route collides with another View.

    """
    # Track the catalog and normalized routes for the complete discovery operation.
    registered_route_keys: set[str] = set()
    discovered_views: list[tuple[ViewDefinition, bytes]] = []

    # Discover JSX source in deterministic order without compiling JavaScript in Python.
    for view_file in sorted(views_directory.rglob("*.jsx")):
        path_without_suffix = view_file.relative_to(views_directory).as_posix().removesuffix(".jsx")
        view_path = f"views/{path_without_suffix}"

        # Read source without parsing or executing JavaScript.
        content = view_file.read_bytes()
        if not content.decode("utf-8").strip():
            msg = f"View source must contain non-whitespace text: {view_file}"
            raise ValueError(msg)

        # Normalize static case and dynamic parameter names for collision detection.
        view_route = view_stem_route(path_without_suffix)
        relative_route = view_route.removeprefix("/")
        route_key = "/".join(":" if segment.startswith(":") else segment.lower() for segment in relative_route.split("/"))

        # View endpoints and browser routes must remain unique across all directories.
        if route_key in registered_route_keys:
            msg = f"Browser route '{view_route}' is already registered"
            raise ValueError(msg)

        # Keep each validated definition paired with its startup source snapshot.
        definition = ViewDefinition(path=view_path, route=view_route)
        discovered_views.append((definition, content))
        registered_route_keys.add(route_key)

    return discovered_views
