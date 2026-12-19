import re
import sys
import json
import anyio
import shlex
import shutil
import tomllib
from typing import cast
from pathlib import Path
from longlink import images, metadata, permissions
from pydantic import Field, BaseModel, ConfigDict, TypeAdapter, ValidationError
from functools import partial
from longlink.cli import errors
from collections.abc import Mapping, Iterator, Sequence
from importlib.metadata import PackageNotFoundError
from importlib.metadata import version as package_version
from longlink.constants import MAX_TCP_PORT
from importlib.resources import files

CONTEXT_IGNORE_PATTERNS = (
    ".git",
    ".hg",
    ".svn",
    ".env",
    ".env.*",
    ".envrc",
    ".storage",
    ".venv",
    "venv",
    ".direnv",
    ".cache",
    "__pycache__",
    "*.py[cod]",
    ".hypothesis",
    ".pytest_cache",
    ".mypy_cache",
    ".pyre",
    ".pytype",
    ".ruff_cache",
    ".tox",
    ".nox",
    ".coverage",
    ".coverage.*",
    "coverage",
    "coverage.xml",
    "htmlcov",
    "build",
    "dist",
    ".eggs",
    "*.egg-info",
    "*.db",
    "*.db-*",
    "*.sqlite",
    "*.sqlite-*",
    "*.sqlite3",
    "*.sqlite3-*",
    "node_modules",
)
DOCKER_CONTEXT_IGNORE_RULES = ("Dockerfile", ".dockerignore")
INSPECTION_TIMEOUT_SECONDS = 30


async def _inspect(root: Path, *, environment: str | None = None) -> bytes:
    """Run an SDK inspector with isolated imports and a separate metadata file.

    Returns
    -------
    bytes
        Inspector metadata read from its temporary result file.

    Raises
    ------
    errors.Error
        The isolated inspector exited unsuccessfully.

    """
    # Let the child own Solution imports and discard its metadata after reading it.
    script = "environments" if environment is not None else "permissions"
    inspector = Path(__file__).with_name(f"{script}.py")
    async with anyio.TemporaryDirectory(prefix=f"longlink-{script}-") as directory:
        result_path = anyio.Path(directory) / "result.json"
        command = [sys.executable, "-P", str(inspector), str(await anyio.Path(root).resolve())]
        if environment is not None:
            command.append(environment)
        command.append(str(result_path))
        with anyio.fail_after(INSPECTION_TIMEOUT_SECONDS):
            result = await anyio.run_process(command, stdout=None, stderr=None, check=False)
        if result.returncode:
            msg = (
                f"Unable to inspect environment model {environment}: child process exited with code {result.returncode}"
                if environment is not None
                else "Unable to inspect main:app permissions; routes must be registered without runtime configuration"
            )
            raise errors.Error(msg)
        return await result_path.read_bytes()


async def read_env_spec(root: Path, pyproject_data: Mapping[str, object]) -> list[metadata.EnvironmentMetadata]:
    """Parse the configured Solution environment model.

    Returns
    -------
    list[metadata.EnvironmentMetadata]
        Validated environment declarations from the isolated inspector.

    Raises
    ------
    errors.Error
        The environment import is invalid, inspection fails, or child metadata is invalid.

    """
    # Require the project configuration that selects the environment model.
    tool_data = pyproject_data.get("tool")
    longlink_data = tool_data.get("longlink") if isinstance(tool_data, dict) else None
    environment_import = longlink_data.get("environments") if isinstance(longlink_data, dict) else None
    if not isinstance(environment_import, str):
        msg = "[tool.longlink].environments must be a module:Class import string"
        raise errors.Error(msg)

    # Parse the configured module and class names without importing Solution code.
    module_name, separator, class_name = environment_import.strip().partition(":")
    module_parts = module_name.split(".")
    if separator != ":" or not all(part.isidentifier() for part in module_parts) or not class_name.isidentifier():
        msg = "[tool.longlink].environments must be a module:Class import string"
        raise errors.Error(msg)

    # Validate the child response before using it as image metadata or a CLI error.
    adapter = TypeAdapter(list[metadata.EnvironmentMetadata] | str)
    try:
        response = await _inspect(root, environment=environment_import)
        environments = adapter.validate_json(response, strict=True)
    except TimeoutError as error:
        msg = f"Unable to inspect environment model {environment_import}: timed out after {INSPECTION_TIMEOUT_SECONDS} seconds"
        raise errors.Error(msg) from error
    except (OSError, ValidationError) as error:
        msg = f"Unable to inspect environment model {environment_import}: invalid child response"
        raise errors.Error(msg) from error

    # The inspector reports expected validation errors as strings.
    if isinstance(environments, str):
        raise errors.Error(environments)

    # Inspectors omit absent descriptions; only legacy image labels may contain null.
    if any(environment.description is None and "description" in environment.model_fields_set for environment in environments):
        msg = f"Unable to inspect environment model {environment_import}: invalid child response"
        raise errors.Error(msg)
    return environments


async def read_permission_spec(root: Path) -> permissions.Catalog:
    """Require reproducible permission metadata from isolated Solution imports.

    Returns
    -------
    permissions.Catalog
        Catalog reproduced identically by two isolated imports.

    Raises
    ------
    errors.Error
        Inspection fails or returns invalid or nondeterministic permission metadata.

    """
    # Inspect twice in fresh processes so import state cannot hide nondeterministic declarations.
    catalogs: list[permissions.Catalog] = []
    for _ in range(2):
        # Validate child metadata before embedding it in the image configuration.
        try:
            response = await _inspect(root)
            catalog = permissions.Catalog.model_validate_json(response)
        except TimeoutError as error:
            msg = f"Unable to inspect main:app permissions: timed out after {INSPECTION_TIMEOUT_SECONDS} seconds"
            raise errors.Error(msg) from error
        except (OSError, ValidationError) as error:
            msg = "Unable to inspect main:app permissions: invalid child response"
            raise errors.Error(msg) from error
        catalogs.append(catalog)
    if catalogs[0] != catalogs[1]:
        msg = "Solution permissions must be deterministic at build time"
        raise errors.Error(msg)
    return catalogs[0]


def read_pyproject(root: Path) -> dict[str, object]:
    """Read and parse the Solution `pyproject.toml`.

    Returns
    -------
    dict[str, object]
        Parsed project configuration.

    Raises
    ------
    errors.Error
        The project file is missing or contains invalid TOML.

    """
    # Resolve and require the project file before parsing metadata.
    pyproject = root / "pyproject.toml"
    if not pyproject.is_file():
        msg = f"Project file not found: {pyproject}"
        raise errors.Error(msg)

    # Parse TOML into project metadata.
    try:
        return tomllib.loads(pyproject.read_text(encoding="utf-8"))
    except tomllib.TOMLDecodeError as error:
        msg = f"Invalid project file {pyproject}: {error}"
        raise errors.Error(msg) from error


def read_project_metadata(pyproject_data: Mapping[str, object]) -> tuple[str, str]:
    """Validate the Solution name, version, and optional description.

    Returns
    -------
    tuple[str, str]
        Project name and version used for image metadata.

    Raises
    ------
    errors.Error
        Project metadata is missing or has invalid name, version, or description values.

    """
    # Require the image metadata before creating any build artifacts.
    project_data = pyproject_data.get("project")
    if not isinstance(project_data, dict):
        msg = "[project] metadata is required"
        raise errors.Error(msg)
    project_name = project_data.get("name")
    project_version = project_data.get("version")
    project_description = project_data.get("description")
    if not isinstance(project_name, str) or not project_name.strip():
        msg = "[project].name is required"
        raise errors.Error(msg)

    # Versions and descriptions become image metadata and must have explicit types.
    if not isinstance(project_version, str) or not project_version.strip():
        msg = "[project].version is required"
        raise errors.Error(msg)
    if project_description is not None and not isinstance(project_description, str):
        msg = "[project].description must be a string"
        raise errors.Error(msg)

    return project_name, project_version


def normalize_package_name(name: str) -> str:
    """Normalize package names consistently across requirements and UV sources.

    Returns
    -------
    str
        Lowercase package name with separator runs replaced by hyphens.

    """
    # Treat runs of dots, underscores, and hyphens as the same package-name separator.
    return re.sub(r"[-_.]+", "-", name).lower()


def _discover_dependency_names(pyproject_data: Mapping[str, object]) -> set[str]:
    """Collect normalized dependency names from all supported requirement sections.

    Returns
    -------
    set[str]
        Dependency names from project requirements, extras, groups, and build requirements.

    """
    # Collect declared dependencies conservatively across optional extras and dependency groups.
    project_data = pyproject_data.get("project")
    dependencies = project_data.get("dependencies", []) if isinstance(project_data, dict) else []
    requirements = list(dependencies) if isinstance(dependencies, list) else []
    optional_dependencies = project_data.get("optional-dependencies") if isinstance(project_data, dict) else None
    if isinstance(optional_dependencies, dict):
        for dependencies in optional_dependencies.values():
            if isinstance(dependencies, list):
                requirements.extend(dependencies)

    # Local source discovery also considers declared dependency groups.
    dependency_groups = pyproject_data.get("dependency-groups")
    if isinstance(dependency_groups, dict):
        for dependencies in dependency_groups.values():
            if isinstance(dependencies, list):
                requirements.extend(dependencies)

    # Retain inherited local build dependencies needed to package the selected projects.
    build_system = pyproject_data.get("build-system")
    build_dependencies = build_system.get("requires") if isinstance(build_system, dict) else None
    if isinstance(build_dependencies, list):
        requirements.extend(build_dependencies)

    # Match requirement names without evaluating extras or platform markers during context preparation.
    dependency_names = set()
    for requirement in requirements:
        match = re.match(r"\s*([A-Za-z0-9][A-Za-z0-9._-]*)", requirement) if isinstance(requirement, str) else None
        if match:
            dependency_names.add(normalize_package_name(match[1]))
    return dependency_names


def _validate_metadata_target(path: Path, workspace_root: Path, label: str) -> None:
    """Keep metadata targets inside the workspace and outside ignored paths.

    Raises
    ------
    errors.Error
        The target escapes the workspace or a symlink references an ignored path.

    """
    # Prevent metadata copying from following links outside the approved workspace.
    target = path.resolve()
    if not target.is_relative_to(workspace_root):
        msg = f"{label} must be inside the UV workspace: {path}"
        raise errors.Error(msg)

    # Keep symbolic metadata files from bypassing the sensitive-path exclusion policy.
    ignore_patterns = shutil.ignore_patterns(*CONTEXT_IGNORE_PATTERNS)
    if path.is_symlink() and ignore_patterns(str(workspace_root), list(target.relative_to(workspace_root).parts)):
        msg = f"{label} must not reference an ignored path: {path}"
        raise errors.Error(msg)


class _Workspace(BaseModel):
    model_config = ConfigDict(strict=True)

    # Membership patterns
    exclude: list[str] = Field(default_factory=list)
    members: list[str] = Field(default_factory=list)

    def paths(self, root: Path) -> set[Path]:
        """Expand declared membership without admitting paths outside the workspace.

        Returns
        -------
        set[Path]
            Workspace root and included directories after exclusions.

        Raises
        ------
        errors.Error
            A pattern or included member escapes the workspace.

        """
        declared_paths: dict[str, set[Path]] = {}
        for field, patterns in (("members", self.members), ("exclude", self.exclude)):
            declared_paths[field] = set()
            for pattern in patterns:
                if not pattern or Path(pattern).is_absolute() or ".." in Path(pattern).parts:
                    msg = f"UV workspace path pattern must stay inside the workspace: {pattern}"
                    raise errors.Error(msg)
                for member in root.glob(pattern):
                    resolved_member = member.resolve()
                    if resolved_member.is_dir():
                        declared_paths[field].add(resolved_member)

        workspace_paths = {root} | (declared_paths["members"] - declared_paths["exclude"])
        for member in workspace_paths:
            if not member.is_relative_to(root):
                msg = f"UV workspace member must be inside the UV workspace: {member}"
                raise errors.Error(msg)
        return workspace_paths


class _WorkspaceProjects:
    """Cache workflow-local manifests and index workspace names as they are needed."""

    def __init__(self, paths: Sequence[Path], data: dict[Path, Mapping[str, object]]) -> None:
        """Retain the declared member order and already-read project metadata."""
        self._paths = iter(paths)
        self._data = data
        self._names: dict[str, Path] = {}

    def read(self, path: Path) -> Mapping[str, object]:
        """Read each project manifest once during build discovery.

        Returns
        -------
        Mapping[str, object]
            Cached or newly parsed project configuration.

        """
        data = self._data.get(path)
        if data is None:
            data = read_pyproject(path)
            self._data[path] = data
        return data

    def get(self, name: str) -> Path | None:
        """Resolve a normalized package name without reading later members prematurely.

        Returns
        -------
        Path | None
            First matching declared member, or None when no project matches.

        """
        if name in self._names:
            return self._names[name]
        for member in self._paths:
            if not (member / "pyproject.toml").is_file():
                continue
            data = self.read(member)
            project = data.get("project")
            project_name = project.get("name") if isinstance(project, dict) else None
            if not isinstance(project_name, str):
                continue
            normalized_name = normalize_package_name(project_name)
            self._names.setdefault(normalized_name, member)
            if normalized_name == name:
                return self._names[name]
        return None

    def dependencies(self, root: Path, inherited_sources: Mapping[str, object], workspace_root: Path) -> Iterator[Path]:
        """Resolve a project's own and inherited local dependencies in authored order.

        Yields
        ------
        Path
            Local dependency directories resolved against their configuration origin.

        """
        data = self.read(root)
        sources = _read_uv_sources(data)
        dependency_names = _discover_dependency_names(data)
        source_configs = list(_source_entries(sources, root))
        own_source_names = {normalize_package_name(name) for name in sources}
        inherited_source_names = dependency_names - own_source_names
        source_configs.extend(
            (name, config, workspace_root)
            for name, config, _ in _source_entries(inherited_sources, workspace_root)
            if normalize_package_name(name) in inherited_source_names
        )
        for name, config, config_root in source_configs:
            path = _resolve_source_path(name, config, config_root=config_root, dependency_names=dependency_names, projects=self)
            if path is not None:
                yield path


def _resolve_workspace(root: Path, pyproject_data: Mapping[str, object]) -> tuple[Path, set[Path], Mapping[str, object]]:
    """Discover and validate the Solution's declared UV workspace.

    Returns
    -------
    tuple[Path, set[Path], Mapping[str, object]]
        Workspace root, admitted project directories, and root project configuration.

    Raises
    ------
    errors.Error
        Workspace patterns or members are unsafe, malformed, or exclude the Solution.

    """
    # Require an explicit UV workspace before expanding the build context beyond the Solution root.
    for candidate in (root, *root.parents):
        # Walk outward until a manifest declares this project's workspace.
        candidate_pyproject = candidate / "pyproject.toml"
        if not candidate_pyproject.is_file():
            continue
        candidate_data = pyproject_data if candidate == root else read_pyproject(candidate)
        tool_data = candidate_data.get("tool")
        uv_data = tool_data.get("uv") if isinstance(tool_data, dict) else None
        workspace_data = uv_data.get("workspace") if isinstance(uv_data, dict) else None

        # Ordinary ancestor projects do not define a UV workspace.
        if not isinstance(workspace_data, dict):
            continue
        try:
            workspace = _Workspace.model_validate(workspace_data)
        except ValidationError as exc:
            field = exc.errors()[0]["loc"][0]
            msg = f"[tool.uv.workspace].{field} must be a list of path patterns"
            raise errors.Error(msg) from exc
        workspace_paths = workspace.paths(candidate)

        # Require the Solution to belong to the discovered workspace, including its implicit root project.
        if root not in workspace_paths:
            msg = f"Solution must be a member of the UV workspace: {root}"
            raise errors.Error(msg)
        return candidate, workspace_paths, candidate_data
    return root, {root}, pyproject_data


def _resolve_source_path(
    source_name: str,
    source_config: object,
    *,
    config_root: Path,
    dependency_names: set[str],
    projects: _WorkspaceProjects,
) -> Path | None:
    """Resolve a local UV source, looking up workspace projects lazily by package name.

    Returns
    -------
    Path | None
        Local project directory, or None for an unused source or a path without a project manifest.

    Raises
    ------
    errors.Error
        A declared workspace dependency has no matching workspace project.

    """
    if not isinstance(source_config, dict):
        return None
    source_path = source_config.get("path")
    if isinstance(source_path, str):
        resolved_source_path = (config_root / source_path).resolve()
    elif source_config.get("workspace") is True:
        dependency_name = normalize_package_name(source_name)
        if dependency_name not in dependency_names:
            return None

        resolved_source_path = projects.get(dependency_name)
        if resolved_source_path is None:
            msg = f"Local dependency must be a member of the UV workspace: {source_name}"
            raise errors.Error(msg)
    else:
        return None

    if resolved_source_path == Path(resolved_source_path.anchor) or not (resolved_source_path / "pyproject.toml").is_file():
        return None
    return resolved_source_path


def _read_uv_sources(pyproject_data: Mapping[str, object]) -> dict[str, object]:
    """Read UV sources only from valid configuration tables.

    Returns
    -------
    dict[str, object]
        UV source table, or an empty mapping when its configuration is absent or malformed.

    """
    tool_data = pyproject_data.get("tool")
    uv_data = tool_data.get("uv") if isinstance(tool_data, dict) else None
    sources = uv_data.get("sources") if isinstance(uv_data, dict) else None
    return sources if isinstance(sources, dict) else {}


def _source_entries(sources: Mapping[str, object], root: Path) -> Iterator[tuple[str, object, Path]]:
    """Normalize UV source alternatives while retaining their configuration directory.

    Yields
    ------
    tuple[str, object, Path]
        Source name, individual configuration, and directory for relative paths.

    """
    for name, configs in sources.items():
        for config in configs if isinstance(configs, list) else [configs]:
            yield name, config, root


def _validate_dependency_path(source: Path, root: Path, workspace_paths: set[Path]) -> None:
    """Reject source directories that cannot be copied as Solution dependencies.

    Raises
    ------
    errors.Error
        A dependency encloses the Solution or is outside it without workspace membership.

    """
    if source != root and root.is_relative_to(source):
        msg = f"Local dependency must not be an ancestor of the Solution: {source}"
        raise errors.Error(msg)
    if not source.is_relative_to(root) and source not in workspace_paths:
        msg = f"Local dependency must be a member of the UV workspace: {source}"
        raise errors.Error(msg)


def resolve_docker_paths(root: Path, pyproject_data: Mapping[str, object]) -> tuple[Path, list[Path], list[Path]]:
    """Resolve the workspace root, local source directories, and required project manifests.

    Returns
    -------
    tuple[Path, list[Path], list[Path]]
        Workspace root, local dependency directories, and sorted required manifests.

    Raises
    ------
    errors.Error
        A local dependency escapes the workspace, encloses the Solution, or lacks workspace membership.

    """
    root = root.resolve()
    workspace_root, workspace_paths, workspace_pyproject_data = _resolve_workspace(root, pyproject_data)

    # Retain inherited workspace sources without installing every configured root source.
    workspace_sources = _read_uv_sources(workspace_pyproject_data)

    # Process Solution sources first, then metadata needed to validate the shared lockfile.
    ordered_workspace_paths = sorted(workspace_paths)
    pending_paths = [(member, False) for member in ordered_workspace_paths if member != root]
    pending_paths.append((root, True))
    seen_paths: set[Path] = set()
    manifest_paths: set[Path] = set()
    projects = _WorkspaceProjects(ordered_workspace_paths, {root: pyproject_data, workspace_root: workspace_pyproject_data})

    # Read transitive local uv source paths so editable dependencies keep their relative paths in Docker.
    while pending_paths:
        source_root, include_source = pending_paths.pop()

        # Skip cyclic or shared dependencies already processed.
        if source_root in seen_paths or (not include_source and source_root / "pyproject.toml" in manifest_paths):
            continue
        if include_source:
            seen_paths.add(source_root)

        # Skip source roots without pyproject files.
        pyproject_path = source_root / "pyproject.toml"
        if not pyproject_path.is_file():
            continue

        # Prevent manifest-only copying from following links outside the approved workspace.
        _validate_metadata_target(pyproject_path, workspace_root, "Project manifest")
        manifest_paths.add(pyproject_path)

        # Preserve all own path sources, but inherit root sources only for declared dependencies.
        inherited_sources = workspace_sources if source_root in workspace_paths and source_root != workspace_root else {}

        # Add local path dependencies to the context.
        for resolved_source_path in projects.dependencies(source_root, inherited_sources, workspace_root):
            # Reject dependencies outside the permitted workspace boundary.
            if not resolved_source_path.is_relative_to(workspace_root):
                msg = f"Local dependency must be inside the UV workspace: {resolved_source_path}"
                raise errors.Error(msg)

            if include_source:
                _validate_dependency_path(resolved_source_path, root, workspace_paths)
            pending_paths.append((resolved_source_path, include_source))

    # Use a shared build context so relative source paths remain valid in container.
    return workspace_root, sorted(seen_paths - {root}), sorted(manifest_paths)


def validate_lockfile(lockfile: Path, workspace_root: Path) -> None:
    """Require a safe lockfile at each operation boundary that relies on it.

    Raises
    ------
    errors.Error
        The lockfile is missing, escapes the workspace, or references an ignored path.

    """
    # Require the actual file before following its resolved target.
    if not lockfile.is_file():
        msg = f"Lockfile not found: {lockfile}"
        raise errors.Error(msg)
    _validate_metadata_target(lockfile, workspace_root, "Lockfile")


def _is_safe_context_symlink(path: Path, source_root: Path, context_root: Path, selected_paths: Sequence[Path]) -> bool:
    """Check whether a relative symlink stays within selected, nonignored sources after relocation.

    Returns
    -------
    bool
        Whether the link can be preserved in the build context.

    """
    link_target = path.readlink()
    if link_target.is_absolute():
        return False

    relative_path = path.relative_to(source_root)
    relocated_target = (context_root / relative_path.parent / link_target).resolve()
    if not relocated_target.is_relative_to(context_root):
        return False

    try:
        target = path.resolve(strict=True)
    except (OSError, RuntimeError):
        return False

    ignore_patterns = shutil.ignore_patterns(*CONTEXT_IGNORE_PATTERNS)
    return (
        target.is_relative_to(source_root)
        and any(target.is_relative_to(selected) for selected in selected_paths)
        and not (target.is_dir() and target in path.parents)
        and not ignore_patterns(str(path.parent), list(target.relative_to(source_root).parts))
    )


def _copy_build_context(
    source_root: Path,
    build_context: Path,
    *,
    selected_paths: Sequence[Path],
    project_manifests: Sequence[Path],
) -> None:
    """Copy selected sources and workspace metadata under the fixed context policy."""
    lockfile = source_root / "uv.lock"

    # Apply a fixed context policy without interpreting project-specific ignore syntax.
    context_root = build_context.resolve()
    metadata_paths = {*project_manifests, lockfile}
    manifest_only_paths = {manifest.parent for manifest in project_manifests} - set(selected_paths)
    ignore_patterns = shutil.ignore_patterns(*CONTEXT_IGNORE_PATTERNS)

    def ignore_context_paths(directory: str, contents: list[str]) -> set[str]:
        """Return ignored paths and unsafe or ignored symlinks.

        Returns
        -------
        set[str]
            Entry names excluded from the Docker build context.

        """
        # Apply the same fixed exclusion policy to copied names and resolved link targets.
        ignored = ignore_patterns(directory, contents)
        if Path(directory) == source_root:
            ignored.update(set(contents).intersection(DOCKER_CONTEXT_IGNORE_RULES))
        for name in contents:
            if name in ignored:
                continue

            # Leave selected directories and metadata to their explicit copy stages.
            path = Path(directory, name)
            if path in selected_paths or path in metadata_paths:
                ignored.add(name)
                continue

            # Prune unrelated projects even when the Solution is the workspace root.
            if path in manifest_only_paths and not any(selected.is_relative_to(path) for selected in selected_paths):
                ignored.add(name)
                continue

            if path.is_symlink() and not _is_safe_context_symlink(path, source_root, context_root, selected_paths):
                ignored.add(name)

        return ignored

    # Copy only the Solution and its local dependencies, keeping workspace-relative paths.
    for selected in selected_paths:
        shutil.copytree(
            selected,
            build_context / selected.relative_to(source_root),
            dirs_exist_ok=True,
            symlinks=True,
            ignore=ignore_context_paths,
        )

    # Keep all project metadata available without copying unrelated workspace source trees.
    for manifest in project_manifests:
        destination = build_context / manifest.relative_to(source_root)
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(manifest, destination)

    # Recheck after Solution imports and filesystem work before copying the authoritative lockfile.
    validate_lockfile(lockfile, source_root)
    shutil.copy2(lockfile, build_context / "uv.lock")

    # Keep Docker's final filter conservative because physical pruning is authoritative.
    build_context.joinpath(".dockerignore").write_text(f"{'\n'.join(DOCKER_CONTEXT_IGNORE_RULES)}\n", encoding="utf-8")


async def _render_image_labels(root: Path, pyproject_data: Mapping[str, object], *, version: str, banner: metadata.Banner | None) -> str:
    """Render OCI and LongLink labels from project metadata and isolated inspectors.

    Returns
    -------
    str
        Dockerfile label instructions in their build order.

    """
    project_data = cast("Mapping[str, object]", pyproject_data["project"])
    project_description = project_data.get("description")
    labels = [f"LABEL org.opencontainers.image.version={json.dumps(version)}"]
    if project_description is not None:
        labels.append(f"LABEL org.opencontainers.image.description={json.dumps(project_description)}")
    if banner is not None:
        labels.append(f"LABEL dev.longlink.banner={json.dumps(banner)}")
    environments = await read_env_spec(root, pyproject_data)
    if environments:
        environment_labels = [environment.model_dump(exclude_none=True) for environment in environments]
        labels.append(f"LABEL dev.longlink.environments={json.dumps(json.dumps(environment_labels, separators=(',', ':')))}")
    catalog = await read_permission_spec(root)
    labels.append(f"LABEL dev.longlink.permissions={json.dumps(catalog.model_dump_json())}")
    return "\n".join(labels)


async def build_solution(root: Path, build_context: Path, *, pyproject_data: Mapping[str, object], version: str) -> None:
    """Create Docker build artifacts from validated Solution metadata.

    Raises
    ------
    errors.Error
        A banner URL is invalid or the Docker build path contains line breaks or glob characters.

    """
    # Resolve build paths using the project metadata prepared by the command.
    tool_data = pyproject_data.get("tool")
    longlink_data = tool_data.get("longlink") if isinstance(tool_data, dict) else None
    banner = None
    if isinstance(longlink_data, dict) and "banner" in longlink_data:
        banner_adapter = TypeAdapter(metadata.Banner)
        try:
            banner = banner_adapter.validate_python(longlink_data["banner"])
        except ValidationError as error:
            msg = "[tool.longlink].banner must be an HTTPS URL without credentials (maximum 2048 characters)"
            raise errors.Error(msg) from error
    source_root, local_source_paths, project_manifests = resolve_docker_paths(root, pyproject_data)

    # Require the authoritative lockfile before importing Solution code or copying source files.
    lockfile = source_root / "uv.lock"
    validate_lockfile(lockfile, source_root)

    # Reject unsafe Solution paths before embedding the working directory in Docker instructions.
    relative_path = root.relative_to(source_root).as_posix()
    if "\r" in relative_path or "\n" in relative_path:
        msg = f"Docker build paths must not contain line breaks: {relative_path!r}"
        raise errors.Error(msg)
    if any(character in relative_path for character in "*?["):
        msg = f"Docker build paths must not contain glob characters: {relative_path!r}"
        raise errors.Error(msg)

    # Use the installed package version when available, falling back for editable source trees.
    try:
        sdk_version = package_version("longlink")
    except PackageNotFoundError:
        sdk_version = "0.0.0"

    # Render standard OCI metadata and LongLink-specific runtime metadata.
    labels = await _render_image_labels(root, pyproject_data, version=version, banner=banner)

    copy_context = partial(
        _copy_build_context,
        source_root,
        build_context,
        selected_paths=(root, *local_source_paths),
        project_manifests=project_manifests,
    )
    await anyio.to_thread.run_sync(copy_context)

    # Write the generated Dockerfile into the temporary build context.
    workdir = "/workspace" if root == source_root else f"/workspace/{root.relative_to(source_root).as_posix()}"
    dockerfile_template = files("longlink").joinpath(".static/docker/Dockerfile").read_text(encoding="utf-8")
    build_context.joinpath("Dockerfile").write_text(
        dockerfile_template.format(
            python_version=".".join(str(part) for part in sys.version_info[:3]),
            workdir=shlex.quote(workdir),
            labels=labels,
            # Quote the installed SDK version as Dockerfile data.
            sdk_version=json.dumps(sdk_version),
        ),
        encoding="utf-8",
    )


def resolve_image_tag(solution_name: str, version: str, registry: str | None = None) -> str:
    """Return the Docker image tag for a Solution name, version, and optional registry.

    Returns
    -------
    str
        Image reference with the version tag and optional registry prefix.

    Raises
    ------
    errors.Error
        The image name, version tag, or registry prefix is invalid.

    """
    image_name = solution_name.strip().lower().replace(" ", "-").replace("_", "-")
    registry_prefix = (registry or "").strip().rstrip("/")

    # Reject generated names Docker cannot accept.
    if not images.DOCKER_NAME_COMPONENT_PATTERN.fullmatch(image_name):
        msg = f"Invalid Docker image name '{image_name}' generated from project name '{solution_name}'"
        raise errors.Error(msg)

    # Reject invalid Docker tags.
    if not images.DOCKER_TAG_PATTERN.fullmatch(version):
        msg = f"Invalid Docker image tag '{version}'"
        raise errors.Error(msg)

    # Add a registry prefix when requested.
    if registry_prefix:
        # Restrict production registries to GHCR while allowing localhost development registries.
        registry_host, *namespace_parts = registry_prefix.split("/")
        host, separator, port = registry_host.partition(":")
        if separator and (not port.isdecimal() or not 1 <= int(port) <= MAX_TCP_PORT):
            msg = "Docker registry port is invalid"
            raise errors.Error(msg)

        # GHCR requires one owner namespace; localhost remains available for development.
        if host != "localhost" and (host != "ghcr.io" or separator or len(namespace_parts) != 1):
            msg = "Docker registry must be ghcr.io/<owner> or localhost"
            raise errors.Error(msg)

        # Validate registry namespace components.
        if any(not images.DOCKER_NAME_COMPONENT_PATTERN.fullmatch(component) for component in namespace_parts):
            msg = f"Invalid Docker image path '{registry_prefix}/{image_name}'"
            raise errors.Error(msg)
        return f"{registry_prefix}/{image_name}:{version}"

    return f"{image_name}:{version}"


async def _docker(command: list[str]) -> None:
    """Stream Docker output and stop the release on a failed command.

    Raises
    ------
    errors.Error
        Docker exited unsuccessfully.

    """
    result = await anyio.run_process(command, stdout=None, stderr=None, check=False)
    if result.returncode:
        msg = f"Docker command failed with exit code {result.returncode}"
        raise errors.Error(msg)


async def _build_image(
    root: Path,
    docker_command: str,
    image_tags: Sequence[str],
    *,
    pyproject_data: Mapping[str, object],
    version: str,
) -> None:
    """Build all requested image tags and release the temporary source context."""
    async with anyio.TemporaryDirectory(prefix="longlink-build-") as temp_dir:
        build_context = Path(temp_dir)
        await build_solution(root, build_context, pyproject_data=pyproject_data, version=version)
        docker_build_command = [docker_command, "build", "--platform", "linux/amd64", "-f", str(build_context / "Dockerfile")]
        for image_tag in image_tags:
            docker_build_command.extend(["-t", image_tag])
        docker_build_command.append(str(build_context))
        await _docker(docker_build_command)


def _image_version(version: str | None, project_version: str) -> str:
    """Resolve the embedded image version independently of its registry tag.

    Returns
    -------
    str
        The explicit image version or the project's version when omitted.

    Raises
    ------
    errors.Error
        An explicit version is empty or contains whitespace or control characters.

    """
    if version is not None and (not version or any(character.isspace() or not character.isprintable() for character in version)):
        msg = "Image version must be nonempty and contain no whitespace or control characters"
        raise errors.Error(msg)
    return version if version is not None else project_version


async def build_command(
    *,
    tag: str | None = None,
    version: str | None = None,
    registry: str | None = None,
    push: bool = False,
    latest: bool = False,
) -> None:
    """Create temporary Docker build artifacts and build the image locally.

    Parameters
    ----------
    tag
        Override the project version used as the image tag, for example dev.
    version
        Override the embedded image version without changing the project version or image tag.
    registry
        Registry prefix: ghcr.io/<owner> for releases or localhost:15000 for development.
    push
        Push the built image tag after building.
    latest
        Also tag the built image as latest.

    Raises
    ------
    errors.Error
        Project or build metadata is invalid, Docker is unavailable, or a Docker command fails.

    """
    # Validate the project and Docker prerequisites before copying source files.
    root = Path(await anyio.Path.cwd())
    pyproject_data = read_pyproject(root)
    solution_name, project_version = read_project_metadata(pyproject_data)
    embedded_version = _image_version(version, project_version)
    image_tag = resolve_image_tag(solution_name, tag or project_version, registry)
    image_tags = [image_tag]

    # Add the latest alias only when it differs from the requested image tag.
    if latest:
        latest_tag = f"{image_tag.rsplit(':', 1)[0]}:latest"
        if latest_tag != image_tag:
            image_tags.append(latest_tag)

    # Require Docker before preparing the build context.
    docker_command = shutil.which("docker")
    if docker_command is None:
        msg = "Docker is required to build images"
        raise errors.Error(msg)

    await _build_image(root, docker_command, image_tags, pyproject_data=pyproject_data, version=embedded_version)

    if push:
        for image_tag in image_tags:
            await _docker([docker_command, "push", image_tag])

    # Report every tag attached to the built image.
    for image_tag in image_tags:
        sys.stdout.write(f"- Built image: {image_tag}\n")

    # Report pushed images only when requested.
    if push:
        for image_tag in image_tags:
            sys.stdout.write(f"- Pushed image: {image_tag}\n")
