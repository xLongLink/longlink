import ssl
import pytest
import asyncio
from aiohttp import web
from pathlib import Path
from longlink import storage
from collections.abc import AsyncGenerator
from longlink.storage import tls
from botocore.exceptions import SSLError
from longlink.utils.settings import Envs


def test_certificate_file_rejects_invalid_pem_before_creating_file(monkeypatch: pytest.MonkeyPatch) -> None:
    """Reject an invalid storage CA before publishing its temporary filename."""

    # Arrange
    def unexpected_file(*_args: object, **_kwargs: object) -> None:
        """Reject temporary file creation before CA validation.

        Raises
        ------
        AssertionError
            Certificate validation incorrectly attempts to create a temporary file.

        """
        msg = "Invalid CA must not create a temporary file"
        raise AssertionError(msg)

    monkeypatch.setattr(tls.tempfile, "NamedTemporaryFile", unexpected_file)

    # Act and assert
    with pytest.raises(ssl.SSLError), tls.certificate_file("storage-ca-pem"):
        pass


@pytest.fixture
async def tls_endpoint(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> AsyncGenerator[tuple[int, str, list[str]]]:
    """Serve an object using a test-only certificate valid for localhost.

    Yields
    ------
    tuple[int, str, list[str]]
    Listening port, self-signed certificate, and received object paths.

    """
    monkeypatch.setenv("AWS_MAX_ATTEMPTS", "1")
    certificate = """-----BEGIN CERTIFICATE-----
MIIBkjCCATmgAwIBAgIUJH4k9xTcobJnLsuLegV32mhPQewwCgYIKoZIzj0EAwIw
FDESMBAGA1UEAwwJbG9jYWxob3N0MB4XDTI2MTIxMTEzMjIxOVoXDTM2MTIwODEz
MjIxOVowFDESMBAGA1UEAwwJbG9jYWxob3N0MFkwEwYHKoZIzj0CAQYIKoZIzj0D
AQcDQgAErVvoaqSz+2ZGDQMumzKtwidZ8FV/0fOewgPhpZLmnaTomBxZFTGptOkh
QRG1KRjVDh4JH53UkTeP461PDJAzDKNpMGcwHQYDVR0OBBYEFG6YHzifD2rVv1Jq
oX1+ICb6dFyCMB8GA1UdIwQYMBaAFG6YHzifD2rVv1JqoX1+ICb6dFyCMA8GA1Ud
EwEB/wQFMAMBAf8wFAYDVR0RBA0wC4IJbG9jYWxob3N0MAoGCCqGSM49BAMCA0cA
MEQCIDkE//wZNw8aqBJTn7hatl3yRvQrJE878zU7d1cGEi8TAiBAVNPaGnncDZ/H
fRrBag1x7YD1/GALzmBjpXl/xZVRqw==
-----END CERTIFICATE-----
"""
    certificate_path = tmp_path / "certificate.pem"
    certificate_path.write_text(certificate, encoding="utf-8")
    key_path = tmp_path / "key.pem"
    key_path.write_text(
        """-----BEGIN PRIVATE KEY-----
MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgrYN9v5D7ljVm7aGq
DAZ8GBXE/KalEMYFcNehu7+yzZKhRANCAAStW+hqpLP7ZkYNAy6bMq3CJ1nwVX/R
857CA+GlkuadpOiYHFkVMam06SFBEbUpGNUOHgkfndSRN4/jrU8MkDMM
-----END PRIVATE KEY-----
""",
        encoding="utf-8",
    )
    key_path.chmod(0o600)
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(certificate_path, key_path)
    received: list[str] = []

    async def report(request: web.Request) -> web.StreamResponse:
        """Return an object only after the client completes its TLS handshake.

        Returns
        -------
        web.StreamResponse
            Stored report bytes.

        """
        received.append(request.path)
        response = web.StreamResponse()
        await response.prepare(request)
        await response.write(b"stored report")
        return response

    application = web.Application()
    application.router.add_get("/{path:.*}", report)
    runner = web.AppRunner(application)
    await runner.setup()
    try:
        site = web.TCPSite(runner, "127.0.0.1", 0, ssl_context=context)
        await site.start()
        _host, port = runner.addresses[0]
        yield port, certificate, received
    finally:
        await runner.cleanup()


@pytest.mark.parametrize(
    ("custom_ca", "host", "error"),
    [
        pytest.param(True, "localhost", None, id="trusted-matching-host"),
        pytest.param(True, "127.0.0.1", "IP address mismatch", id="trusted-wrong-host"),
        pytest.param(False, "localhost", "self-signed certificate", id="untrusted-certificate"),
    ],
)
async def test_storage_verifies_server_certificate_and_hostname(
    production_settings: dict[str, str | int],
    tls_endpoint: tuple[int, str, list[str]],
    host: str,
    error: str | None,
    *,
    custom_ca: bool,
) -> None:
    """Require trusted certificates and matching hostnames before returning stored bytes."""
    # Arrange
    port, certificate, received = tls_endpoint
    settings = Envs.model_validate(
        production_settings
        | {"STORAGE_ENDPOINT_URL": f"https://{host}:{port}"}
        | ({"STORAGE_CERTIFICATE": certificate} if custom_ca else {}),
    )
    objects = storage.create_storage(settings)
    try:
        # Act and assert
        async with asyncio.timeout(10):
            if error is None:
                async with objects.open("report") as reader:
                    assert await reader.read() == b"stored report"
                assert received == ["/acme/solutions/dashboard/report"]
            else:
                with pytest.raises(SSLError, match=error):
                    async with objects.open("report"):
                        pytest.fail("Unverified servers must not expose stored objects")
                assert received == []
    finally:
        await objects.close()
