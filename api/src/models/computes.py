import json
import yaml
from uuid import UUID
from typing import Annotated, cast
from pydantic import Field, HttpUrl, BaseModel, ConfigDict, BeforeValidator, field_validator


class _Kubeconfig(BaseModel):
    model_config = ConfigDict(strict=True)

    # Connection catalog
    users: list[object]
    clusters: list[object]
    contexts: list[object]
    current_context: str = Field(alias="current-context")


def kubeconfig_mapping(value: object) -> dict[str, object]:
    """Parse one YAML or mapping kubeconfig into a JSON-compatible mapping.

    Returns:
        The validated JSON-compatible kubeconfig mapping.

    Raises:
        ValueError: If YAML is invalid, the value is not a JSON-compatible mapping,
            selected context references are invalid, or credentials depend on local files or providers.

    """
    # Parse user-supplied YAML only at the API boundary.
    if isinstance(value, str):
        try:
            value = yaml.safe_load(value)

        # Normalize parser errors into model validation failures.
        except yaml.YAMLError as exc:
            msg = "Kubernetes kubeconfig must be valid YAML"
            raise ValueError(msg) from exc

    # Canonicalize values so the database JSON column never receives YAML-only types or non-string keys.
    try:
        value = cast("dict[str, object]", json.loads(json.dumps(value)))
    except TypeError as exc:
        msg = "Kubernetes kubeconfig must be JSON-compatible"
        raise ValueError(msg) from exc

    # Require a selected context with resolvable cluster and user entries before persisting the connection.
    config = _Kubeconfig.model_validate(value)

    cluster_names = {
        entry.get("name")
        for entry in config.clusters
        if isinstance(entry, dict) and isinstance(entry.get("name"), str) and isinstance(entry.get("cluster"), dict)
    }

    # Context authentication references must resolve to named user mappings.
    user_names = {
        entry.get("name")
        for entry in config.users
        if isinstance(entry, dict) and isinstance(entry.get("name"), str) and isinstance(entry.get("user"), dict)
    }
    # Validate references only for the selected kubeconfig context.
    selected_context = next(
        (
            entry["context"]
            for entry in config.contexts
            if isinstance(entry, dict) and entry.get("name") == config.current_context and isinstance(entry.get("context"), dict)
        ),
        None,
    )
    if selected_context is None:
        msg = "Kubernetes kubeconfig current-context must reference a configured cluster and user"
        raise ValueError(msg)
    if (
        not isinstance(selected_context.get("cluster"), str)
        or not isinstance(selected_context.get("user"), str)
        or selected_context.get("cluster") not in cluster_names
        or selected_context.get("user") not in user_names
    ):
        msg = "Kubernetes kubeconfig current-context must reference a configured cluster and user"
        raise ValueError(msg)

    # Kubeconfig exec authentication runs administrator-supplied commands in the API worker.
    for entry in config.users:
        if not isinstance(entry, dict):
            continue

        # Stored kubeconfig data must never launch local authentication programs.
        user = entry.get("user")
        if isinstance(user, dict) and "exec" in user:
            msg = "Kubernetes kubeconfig exec authentication is not allowed"
            raise ValueError(msg)
        if isinstance(user, dict) and user.keys() & {"auth-provider", "tokenFile", "client-key", "client-certificate"}:
            msg = "Kubernetes kubeconfig requires inline credentials"
            raise ValueError(msg)

    for entry in config.clusters:
        cluster = entry.get("cluster") if isinstance(entry, dict) else None
        if isinstance(cluster, dict) and "server" in cluster and not isinstance(cluster["server"], str):
            msg = "Kubernetes cluster server must be a URL string"
            raise ValueError(msg)
        if isinstance(cluster, dict) and "certificate-authority" in cluster:
            msg = "Kubernetes kubeconfig requires inline certificate authority data"
            raise ValueError(msg)

    return value


class ComputeRegistryCreate(BaseModel):
    """Validate one compute registry creation payload."""

    # External endpoints
    gateway_url: str = Field(max_length=512)
    storage_endpoint: str = Field(max_length=512)

    @field_validator("gateway_url", "storage_endpoint")
    @classmethod
    def validate_endpoint(cls, value: str) -> str:
        """Normalize and validate one credential-free HTTPS endpoint origin.

        Returns:
            The HTTPS origin with an explicit port.

        Raises:
            ValueError: If the endpoint is not HTTPS or includes credentials, a non-root path, a query, or a fragment.

        """
        # Supply HTTPS when an administrator enters only a host and optional port.
        if "://" not in value:
            value = f"https://{value}"

        # Use one URL parser for HTTPS origin validation and explicit or default ports.
        url = HttpUrl(value)
        if (
            url.scheme != "https"
            or url.path not in {None, "/"}
            or any(part is not None for part in (url.username, url.password, url.query, url.fragment))
        ):
            msg = "Endpoint must be an HTTPS origin without credentials, path, query, or fragment"
            raise ValueError(msg)
        return f"https://{url.host}:{url.port}"

    # Metadata
    name: str = Field(min_length=1, max_length=128)

    # Connection
    kubeconfig: Annotated[dict[str, object], BeforeValidator(kubeconfig_mapping)]


class ComputeRegistryResponse(BaseModel):
    """Describe one compute backend without exposing its private connection state or secrets."""

    model_config = ConfigDict(from_attributes=True)

    # Identifier
    id: UUID

    # Metadata
    name: str

    # Gateway
    gateway_url: str

    # Database
    database_storage_class: str

    # Object storage
    storage_endpoint: str
