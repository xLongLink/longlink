import ssl
import base64
from typing import TYPE_CHECKING
from src.kubernetes.resources import Secret

if TYPE_CHECKING:
    from kubernetes.aio.dynamic import DynamicClient


async def certificate(api: "DynamicClient", namespace: str, name: str, *, entry: str = "tls.crt") -> str:
    """Read one valid TLS certificate from a Kubernetes Secret.

    Returns:
        The decoded PEM certificate from the requested Secret entry.

    Raises:
        TypeError: If the Secret entry is not a string.
        ValueError: If the entry is missing or does not contain a valid TLS certificate.

    """
    # Decode the Kubernetes TLS Secret into the PEM trust data used by Platform clients.
    secret = Secret(name, namespace=namespace, api=api)
    await secret.refresh()
    data = secret.raw.get("data", {})
    encoded_certificate = data.get(entry) if isinstance(data, dict) else None
    if encoded_certificate is None:
        msg = f"{namespace}/{name} must contain a TLS certificate"
        raise ValueError(msg)
    if not isinstance(encoded_certificate, str):
        msg = f"{namespace}/{name} must contain a TLS certificate"
        raise TypeError(msg)

    # Validate both the Secret encoding and the PEM trust material.
    try:
        value = base64.b64decode(encoded_certificate, validate=True).decode("utf-8")
        ssl.create_default_context(cadata=value)
    except (ValueError, UnicodeDecodeError, ssl.SSLError) as exc:
        msg = f"{namespace}/{name} must contain a valid TLS certificate"
        raise ValueError(msg) from exc
    return value
