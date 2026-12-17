import base64
import pytest
from unittest.mock import AsyncMock
from src.kubernetes import tls
from kubernetes.aio.dynamic import DynamicClient

CERTIFICATE = """-----BEGIN CERTIFICATE-----
MIIBhjCCASugAwIBAgIUaroYj0qCR9710sCR1wcSoCpSdlYwCgYIKoZIzj0EAwIw
GDEWMBQGA1UEAwwNbG9uZ2xpbmstdGVzdDAeFw0yNjEwMTYwOTM5MDRaFw0yNjEw
MTcwOTM5MDRaMBgxFjAUBgNVBAMMDWxvbmdsaW5rLXRlc3QwWTATBgcqhkjOPQIB
BggqhkjOPQMBBwNCAATfV7rrs1whxoJLLEQN8WYIWD1/12xrOAahKmaVQr5FYaFL
0bAUgZ4HIR2jVV55nx/4lGoHQXmAYaUXOAlaZ0Kqo1MwUTAdBgNVHQ4EFgQUAgDj
atEooydZjC8geNQV2C8uID8wHwYDVR0jBBgwFoAUAgDjatEooydZjC8geNQV2C8u
ID8wDwYDVR0TAQH/BAUwAwEB/zAKBggqhkjOPQQDAgNJADBGAiEAuAYSuMB/Yg8K
Yfk9JVeTL2Vmdlv18UUcKYdmEpj+ZtcCIQC3bEzu0sEklPF8Gf9lW1Ku/7XKe4uX
uCtTVjiqFnYv8w==
-----END CERTIFICATE-----
"""

INVALID_CERTIFICATES = [
    ({}, ValueError),
    ({"tls.crt": 12}, TypeError),
    ({"tls.crt": "not base64"}, ValueError),
    ({"tls.crt": base64.b64encode(b"not a certificate").decode()}, ValueError),
]


@pytest.mark.parametrize(("data", "error"), INVALID_CERTIFICATES)
async def test_certificate_rejects_missing_or_invalid_trust_data(
    data: dict,
    error: type[Exception],
) -> None:
    """Do not admit unusable Kubernetes trust material as a client certificate."""
    # Arrange
    api = AsyncMock(spec=DynamicClient)
    api.get.return_value = {"data": data}

    # Act / Assert
    with pytest.raises(error, match=r"system/gateway must contain a .*certificate"):
        await tls.certificate(api, "system", "gateway")


async def test_certificate_decodes_selected_ca_entry() -> None:
    """Read CA data from its named key and validate it with the real SSL parser."""
    # Arrange
    api = AsyncMock(spec=DynamicClient)
    api.get.return_value = {"data": {"ca.crt": base64.b64encode(CERTIFICATE.encode()).decode()}}

    # Act
    result = await tls.certificate(api, "system", "database-ca", entry="ca.crt")

    # Assert
    assert result == CERTIFICATE
