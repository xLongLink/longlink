import ssl
import sqlalchemy.engine
from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class DatabaseConnection:
    """Define one validated Platform database URL and its driver arguments."""

    url: sqlalchemy.engine.URL
    connect_args: dict[str, object]


def database(database_url: str) -> DatabaseConnection:
    """Validate and normalize the Platform database connection.

    Returns:
        The normalized async database URL and driver-specific connection arguments.

    Raises:
        ValueError: If the database URL, backend, credentials, TLS options, or query arguments are unsupported or invalid.

    """
    parsed_url = sqlalchemy.engine.make_url(database_url)

    # Local development and tests use the supported asynchronous SQLite driver unchanged.
    if parsed_url.drivername == "sqlite+aiosqlite":
        return DatabaseConnection(parsed_url, {})

    # Build aiomysql's required SSL context from canonical MySQL URL parameters.
    if parsed_url.drivername == "mysql+aiomysql":
        return _mysql(parsed_url)

    # PostgreSQL Platform access requires the supported asynchronous driver.
    if parsed_url.drivername != "postgresql+asyncpg":
        msg = "Database URL must use sqlite+aiosqlite, mysql+aiomysql, or postgresql+asyncpg"
        raise ValueError(msg)
    return _postgresql(parsed_url)


def _mysql(parsed_url: sqlalchemy.engine.URL) -> DatabaseConnection:
    """Normalize MySQL URL parameters into driver connection arguments.

    Returns:
        The URL without TLS query parameters and its UTC and TLS connection arguments.

    Raises:
        ValueError: If a TLS parameter is unsupported, repeated, or inconsistent.

    """
    tls_parameters = {"ssl-mode", "ssl_ca", "ssl_cert", "ssl_key", "ssl_check_hostname"}
    unsupported = {key for key in parsed_url.query if key.lower().startswith("ssl") and key not in tls_parameters}
    if unsupported:
        msg = f"MySQL database URL has unsupported TLS parameters: {', '.join(sorted(unsupported))}"
        raise ValueError(msg)

    # Default MySQL connections to certificate and hostname verification.
    sslmode = parsed_url.query.get("ssl-mode", "VERIFY_IDENTITY")
    if not isinstance(sslmode, str) or sslmode not in {"DISABLED", "REQUIRED", "VERIFY_CA", "VERIFY_IDENTITY"}:
        msg = "MySQL database URL has an invalid ssl-mode"
        raise ValueError(msg)

    ssl_ca = parsed_url.query.get("ssl_ca")
    if ssl_ca is not None and not isinstance(ssl_ca, str):
        msg = "MySQL database URL must define one ssl_ca value"
        raise ValueError(msg)

    # Client certificate paths are scalar query values, never repeated parameters.
    ssl_cert = parsed_url.query.get("ssl_cert")
    if ssl_cert is not None and not isinstance(ssl_cert, str):
        msg = "MySQL database URL must define one ssl_cert value"
        raise ValueError(msg)

    ssl_key = parsed_url.query.get("ssl_key")
    if ssl_key is not None and not isinstance(ssl_key, str):
        msg = "MySQL database URL must define one ssl_key value"
        raise ValueError(msg)

    # A client private key has no meaning without its certificate.
    if ssl_key is not None and ssl_cert is None:
        msg = "MySQL database URL requires ssl_cert with ssl_key"
        raise ValueError(msg)

    ssl_check_hostname = parsed_url.query.get("ssl_check_hostname")
    if ssl_check_hostname is not None and (not isinstance(ssl_check_hostname, str) or ssl_check_hostname not in {"true", "false"}):
        msg = "MySQL database URL has an invalid ssl_check_hostname"
        raise ValueError(msg)

    # Hostname policy must agree with the selected MySQL verification mode.
    if ssl_check_hostname is not None and (ssl_check_hostname == "true") != (sslmode == "VERIFY_IDENTITY"):
        msg = "MySQL ssl_check_hostname conflicts with ssl-mode"
        raise ValueError(msg)

    normalized_url = parsed_url.difference_update_query(tls_parameters)

    # Keep MySQL temporal functions and TIMESTAMP conversions in UTC for every connection.
    connect_args: dict[str, object] = {"init_command": "SET time_zone = '+00:00'"}
    context = _mysql_tls(sslmode, ssl_ca, ssl_cert, ssl_key)
    if context is not None:
        connect_args["ssl"] = context
    return DatabaseConnection(normalized_url, connect_args)


def _mysql_tls(sslmode: str, ssl_ca: str | None, ssl_cert: str | None, ssl_key: str | None) -> ssl.SSLContext | None:
    """Construct MySQL transport security from validated URL parameters.

    Returns:
        The configured TLS context, or None when TLS is explicitly disabled.

    Raises:
        ValueError: If certificate options conflict with the TLS verification mode.

    """
    if sslmode == "DISABLED":
        if ssl_ca is not None or ssl_cert is not None:
            msg = "Disabled MySQL TLS cannot include certificates"
            raise ValueError(msg)
        return None

    # REQUIRED encrypts transport without authenticating the server.
    if sslmode == "REQUIRED":
        if ssl_ca is not None:
            msg = "MySQL ssl_ca requires VERIFY_CA or VERIFY_IDENTITY"
            raise ValueError(msg)

        context = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
        context.check_hostname = False
        context.verify_mode = ssl.CERT_NONE
    else:
        context = ssl.create_default_context(cafile=ssl_ca)
        context.check_hostname = sslmode == "VERIFY_IDENTITY"

    # Load an optional provider-issued client identity.
    if ssl_cert is not None:
        context.load_cert_chain(ssl_cert, keyfile=ssl_key)
    return context


def _postgresql(parsed_url: sqlalchemy.engine.URL) -> DatabaseConnection:
    """Normalize PostgreSQL TLS and UTC connection settings.

    Returns:
        The URL with an explicit SSL mode and UTC server settings.

    Raises:
        ValueError: If SSL query parameters use an unsupported name or mode.

    """
    # Reject libpq and case variants instead of silently normalizing unsupported options.
    if any(key.lower() in {"ssl", "sslmode"} and key != "ssl" for key in parsed_url.query):
        msg = "PostgreSQL database URL must use the lowercase ssl parameter"
        raise ValueError(msg)

    # Validate an explicit SSL mode or apply the secure deployment default.
    sslmode = parsed_url.query.get("ssl", "require")
    if not isinstance(sslmode, str) or sslmode not in {"disable", "require"}:
        msg = "PostgreSQL database URL has an invalid SSL mode"
        raise ValueError(msg)

    return DatabaseConnection(parsed_url.update_query_dict({"ssl": sslmode}), {"server_settings": {"timezone": "UTC"}})
