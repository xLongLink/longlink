import ssl
import pytest
import asyncio
import sqlite3
from typing import Literal
from pathlib import Path
from longlink import Company, CompanyDB, LegalForm, PlatformModel
from pydantic import BaseModel, ValidationError
from sqlmodel import SQLModel, select
from sqlalchemy import text, event, literal
from sqlalchemy.exc import OperationalError
from longlink.database import base as database_base
from sqlalchemy.engine import URL, make_url
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncConnection, create_async_engine
from longlink.utils.settings import Envs
from sqlmodel.ext.asyncio.session import AsyncSession


@pytest.fixture(params=[Company, CompanyDB])
def company_model(request: pytest.FixtureRequest) -> type[Company]:
    """Exercise company rules with and without ORM instrumentation."""

    return request.param


def test_company_profile_has_no_orm_state() -> None:
    """Validate collector data without acquiring SQLModel or SQLAlchemy state."""

    # Arrange
    data = {"uid": "CHE123456789", "name": "Company", "ehra": "123"}

    # Act
    profile = Company.model_validate(data)

    # Assert
    assert isinstance(profile, BaseModel)
    assert not isinstance(profile, SQLModel)
    assert not hasattr(profile, "_sa_instance_state")
    assert not hasattr(Company, "metadata")
    assert profile.slug == "company-123"
    assert profile.logo_url is None
    assert profile.registry_url == "https://www.zefix.admin.ch/en/search/entity/list/firm/123"
    assert profile.resolved_legal_form is None
    assert profile.locations == []
    assert profile.model_fields_set == {"uid", "name", "ehra", "slug"}


def test_company_constructor_retains_sqlmodel_validation_semantics() -> None:
    """Keep direct table construction distinct from explicit profile validation."""

    # Arrange and act
    company = CompanyDB(uid="CHE123456789", name="", ehra="123", slug="company", website="not a URL")

    # Assert
    assert company.name == ""
    assert company.website == "not a URL"
    with pytest.raises(ValidationError):
        CompanyDB.model_validate(company.model_dump())


async def test_company_collector_persists_profile_outside_solution_metadata() -> None:
    """Use the shared model with a collector-owned session without changing Solution tables."""

    # Arrange
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    image = bytes.fromhex("52494646220000005745425056503820160000003001009d012a010001000ec0fe25a400037000000000")
    company = CompanyDB.model_validate(
        {
            "uid": "CHE123456789",
            "name": "Collected company",
            "slug": "collected-company",
            "ehra": "123",
            "logo": image,
            "website": "https://example.com",
            "canton": "ZH",
            "address": "Bahnhofstrasse 1, 8001 Zürich",
            "locations": [{"kind": "office", "address": "Bundesplatz 1, 3011 Bern"}],
            "legal_form": "0106",
        }
    )
    assert company.logo_url == "/api/v1/companies/collected-company/logo"
    assert company.legal_form is LegalForm.CORPORATION
    assert company.model_dump(mode="json", include={"legal_form"})["legal_form"] == "0106"

    try:
        # Act
        async with engine.begin() as connection:
            await connection.execute(text("PRAGMA foreign_keys=ON"))
            await connection.run_sync(PlatformModel.metadata.create_all)
        async with AsyncSession(engine, expire_on_commit=False) as session:
            session.add(company)
            await session.commit()
        async with AsyncSession(engine) as session:
            result = await session.exec(select(CompanyDB).where(CompanyDB.legal_form == LegalForm.CORPORATION))
            persisted = result.one()
            result = await session.exec(select(CompanyDB).where(CompanyDB.legal_form == "0106"))
            assert result.one() is persisted
            assert await session.scalar(text("SELECT legal_form FROM companies")) == "0106"

        # Assert
        assert persisted is not None
        assert persisted.name == "Collected company"
        assert persisted.logo == image
        assert persisted.logo_url == "/api/v1/companies/collected-company/logo"
        assert persisted.website == "https://example.com/"
        assert persisted.registry_url == "https://www.zefix.admin.ch/en/search/entity/list/firm/123"
        assert "registry_url" not in PlatformModel.metadata.tables["companies"].columns
        assert Company.model_validate({"uid": "CHE123456789", "name": "Company", "slug": "company"}).registry_url is None
        assert persisted.legal_form is LegalForm.CORPORATION
        assert persisted.canton == "ZH"
        assert persisted.address == "Bahnhofstrasse 1, 8001 Zürich"
        assert persisted.locations == [{"kind": "office", "address": "Bundesplatz 1, 3011 Bern"}]
        assert "legal_seat" not in persisted.model_dump()
        assert "legal_seat" not in PlatformModel.metadata.tables["companies"].columns
        assert persisted.resolved_legal_form == "Corporation (Ltd)"
        assert issubclass(CompanyDB, PlatformModel)
        assert CompanyDB.metadata is PlatformModel.metadata
        assert PlatformModel.metadata is not SQLModel.metadata
        assert set(PlatformModel.metadata.tables) == {"companies"}
        assert not {"companies", "legal_forms", "municipalities"} & SQLModel.metadata.tables.keys()
    finally:
        # Release the collector-owned engine.
        await engine.dispose()


@pytest.mark.parametrize("name", ["", "x" * 256])
def test_company_collector_rejects_invalid_name_lengths(company_model: type[Company], name: str) -> None:
    """Reject company names outside the eCH-0108 unitNameType range."""

    # Arrange
    profile = {"uid": "CHE123456789", "name": name, "slug": "company"}

    # Act and assert
    with pytest.raises(ValidationError, match="name"):
        company_model.model_validate(profile)


@pytest.mark.parametrize(
    ("field", "value", "expected"),
    [
        ("name", "x" * 255, "x" * 255),
        ("slug", "x" * 255, "x" * 255),
        ("website", "https://example.com/" + "x" * 235, "https://example.com/" + "x" * 235),
        ("website", "https://example.com", "https://example.com/"),
        ("website", None, None),
        ("locations", [{"address": None, "kind": "office"}], [{"address": None, "kind": "office"}]),
    ],
)
def test_company_profile_preserves_valid_fields(company_model: type[Company], field: str, value: object, expected: object) -> None:
    """Retain boundary values, explicit nulls, and normalized public data."""

    # Arrange
    profile = {"uid": "CHE123456789", "name": "Company", "slug": "company", field: value}

    # Act
    company = company_model.model_validate(profile)

    # Assert
    assert getattr(company, field) == expected
    assert field in company.model_fields_set


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("uid", "x" * 13),
        ("website", ""),
        ("website", "ftp://example.com"),
        ("website", "https://example.com/" + "x" * 236),
        ("website", "https://" + ".".join(["a" * 60] * 4) + ".com"),
        ("locations", None),
        ("locations", [{"address": 123}]),
    ],
)
def test_company_profile_rejects_invalid_fields(company_model: type[Company], field: str, value: object) -> None:
    """Reject malformed public data through both validation entry points."""

    # Arrange
    profile = {"uid": "CHE123456789", "name": "Company", "slug": "company", field: value}

    # Act and assert
    with pytest.raises(ValidationError) as error:
        company_model.model_validate(profile)
    assert field in {issue["loc"][0] for issue in error.value.errors()}


@pytest.mark.parametrize(
    ("name", "ehra", "expected"),
    [
        ("Example & Company AG", "123", "example-company-ag-123"),
        ("École Zürich SA", "0042", "ecole-zurich-sa-0042"),
        ("東京", "456", "company-456"),
        ("x" * 255, "12345678901234567890", "x" * 234 + "-12345678901234567890"),
        ("x" * 233 + " & Company", "12345678901234567890", "x" * 233 + "-12345678901234567890"),
    ],
)
def test_company_generates_omitted_slug(company_model: type[Company], name: str, ehra: str, expected: str) -> None:
    """Generate bounded ASCII slugs without changing caller-owned profiles."""

    # Arrange
    profile = {"uid": "CHE123456789", "name": name, "ehra": ehra}

    # Act
    company = company_model.model_validate(profile)

    # Assert
    assert company.slug == expected
    assert "slug" not in profile


def test_company_preserves_existing_identity_and_slug(company_model: type[Company]) -> None:
    """Retain row identity and a supplied slug when the company name changes."""

    # Arrange
    original = company_model.model_validate({"uid": "CHE123456789", "name": "Original Company", "ehra": "123"})
    profile = original.model_dump() | {"name": "Renamed Company"}

    # Act
    company = company_model.model_validate(profile)

    # Assert
    assert company.id == original.id
    assert company.slug == "original-company-123"


@pytest.mark.parametrize("slug", ["", None, "x" * 256])
def test_company_rejects_invalid_supplied_slug(company_model: type[Company], slug: str | None) -> None:
    """Validate supplied slugs instead of replacing invalid values."""

    # Arrange
    profile = {"uid": "CHE123456789", "name": "Company", "ehra": "123", "slug": slug}

    # Act and assert
    with pytest.raises(ValidationError, match="slug"):
        company_model.model_validate(profile)


@pytest.mark.parametrize(
    ("source", "field"),
    [
        ({"ehra": "123"}, "name"),
        ({"name": None, "ehra": "123"}, "name"),
        ({"name": 123, "ehra": "123"}, "name"),
        ({"name": "", "ehra": "123"}, "name"),
        ({"name": "x" * 256, "ehra": "123"}, "name"),
        ({"name": "Company"}, "slug"),
        ({"name": "Company", "ehra": None}, "slug"),
        ({"name": "Company", "ehra": ""}, "slug"),
        ({"name": "Company", "ehra": "../123"}, "slug"),
        ({"name": "Company", "ehra": "١٢٣"}, "slug"),
        ({"name": "Company", "ehra": 123}, "ehra"),
        ({"name": "Company", "ehra": "1" * 21}, "ehra"),
    ],
)
def test_company_rejects_invalid_slug_sources(company_model: type[Company], source: dict[str, object], field: str) -> None:
    """Report field validation errors for missing or invalid slug source data."""

    # Arrange
    profile = {"uid": "CHE123456789", **source}

    # Act and assert
    with pytest.raises(ValidationError) as error:
        company_model.model_validate(profile)
    assert field in {issue["loc"][0] for issue in error.value.errors()}


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        ("0106", LegalForm.CORPORATION),
        ("Corporation (Ltd)", LegalForm.CORPORATION),
        (LegalForm.CORPORATION, LegalForm.CORPORATION),
        (None, None),
    ],
)
def test_company_collector_resolves_legal_forms(company_model: type[Company], value: str | None, expected: LegalForm | None) -> None:
    """Resolve supported input forms and preserve explicit null overrides."""

    # Arrange
    profile = {"uid": "CHE123456789", "name": "Company", "slug": "company", "legal_form": value}

    # Act
    company = company_model.model_validate(profile)

    # Assert
    assert company.legal_form is expected
    assert "legal_form" in company.model_fields_set
    assert company.model_dump()["legal_form"] is expected
    assert company.resolved_legal_form == ("Corporation (Ltd)" if expected is not None else None)


@pytest.mark.parametrize(
    "value",
    [
        "106",
        "00106",
        "x106",
        "٠١٠٦",
        "9999",
        "CORPORATION",
        "Aktiengesellschaft",
        "Limited liability company",
        "corporation (ltd)",
        "Corporation (Ltd) ",
        "",
        106,
        True,
        b"0106",
        ["0106"],
        {"code": "0106"},
    ],
)
def test_company_collector_rejects_invalid_legal_forms(company_model: type[Company], value: object) -> None:
    """Reject unknown codes, legacy labels, and values that require coercion."""

    # Arrange
    profile = {"uid": "CHE123456789", "name": "Company", "slug": "company", "legal_form": value}

    # Act and assert
    with pytest.raises(ValidationError, match="Unknown legal form"):
        company_model.model_validate(profile)


@pytest.mark.parametrize(
    "description",
    [
        pytest.param(None, id="null"),
        pytest.param("", id="empty"),
        pytest.param("a" * 65535, id="ascii-boundary"),
        pytest.param("😀" * 16383 + "éx", id="multibyte-boundary"),
    ],
)
def test_company_collector_preserves_descriptions_within_byte_capacity(company_model: type[Company], description: str | None) -> None:
    """Preserve optional descriptions and exact UTF-8 storage boundaries."""

    # Arrange
    profile = {"uid": "CHE123456789", "name": "Company", "slug": "company", "description": description}

    # Act
    company = company_model.model_validate(profile)

    # Assert
    assert company.description == description


@pytest.mark.parametrize(
    "description", [pytest.param("a" * 65536, id="ascii-overflow"), pytest.param("😀" * 16383 + "éxx", id="multibyte-overflow")]
)
def test_company_collector_rejects_descriptions_exceeding_byte_capacity(company_model: type[Company], description: str) -> None:
    """Reject UTF-8 byte overflow even when the character count fits."""

    # Arrange
    profile = {"uid": "CHE123456789", "name": "Company", "slug": "company", "description": description}

    # Act and assert
    with pytest.raises(ValidationError, match="description exceeds database byte capacity 65535"):
        company_model.model_validate(profile)


@pytest.mark.parametrize("size", [None, 12, 65534, 65535])
def test_company_collector_preserves_logos_within_byte_capacity(company_model: type[Company], size: int | None) -> None:
    """Preserve nulls and signature-correct bytes at the storage boundary."""

    # Arrange
    image = b"RIFF" + (size - 8).to_bytes(4, "little") + b"WEBP" + bytes(size - 12) if size is not None else None
    profile = {"uid": "CHE123456789", "name": "Company", "slug": "company", "logo": image}

    # Act
    company = company_model.model_validate(profile)
    validated = company_model.validate_logo(image)

    # Assert
    assert company.logo is image
    assert validated is image
    assert company.logo_url == ("/api/v1/companies/company/logo" if image is not None else None)


def test_company_collector_rejects_logo_byte_overflow(company_model: type[Company]) -> None:
    """Reject oversized images through model and direct boundary validation."""

    # Arrange
    image = b"RIFF" + (65536 - 8).to_bytes(4, "little") + b"WEBP" + bytes(65536 - 12)
    profile = {"uid": "CHE123456789", "name": "Company", "slug": "company", "logo": image}

    # Act and assert
    with pytest.raises(ValidationError, match="Logo must contain at most 65535 bytes of image data"):
        company_model.model_validate(profile)
    with pytest.raises(ValueError, match="Logo must contain at most 65535 bytes of image data"):
        company_model.validate_logo(image)


@pytest.mark.parametrize(
    "image",
    [
        pytest.param(b"\x89PNG\r\n\x1a\n", id="png"),
        pytest.param(b"<svg/>", id="svg"),
        pytest.param(b"random bytes", id="wrong-riff-signature"),
        pytest.param(b"RIFF\x04\x00\x00\x00WAVE", id="wrong-webp-signature"),
        pytest.param(b"RIFF\x04\x00\x00\x00WEB", id="truncated-header"),
        pytest.param(b"RIFF\x00\x00\x00\x00WEBP", id="declared-size-too-small"),
        pytest.param(b"RIFF\x08\x00\x00\x00WEBP", id="declared-size-too-large"),
        pytest.param(b"RIFF\x04\x00\x00\x00WEBPjunk", id="trailing-junk"),
    ],
)
def test_company_collector_rejects_non_webp_images(company_model: type[Company], image: bytes) -> None:
    """Reject other formats and inconsistent WebP container lengths."""

    # Arrange
    profile = {"uid": "CHE123456789", "name": "Company", "slug": "company", "logo": image}

    # Act and assert
    with pytest.raises(ValidationError, match="WebP"):
        company_model.model_validate(profile)
    with pytest.raises(ValueError, match="WebP"):
        company_model.validate_logo(image)


@pytest.mark.parametrize(
    "image",
    [
        pytest.param("RIFF\x04\x00\x00\x00WEBP", id="string"),
        pytest.param(bytearray(b"RIFF\x04\x00\x00\x00WEBP"), id="bytearray"),
        pytest.param(memoryview(b"RIFF\x04\x00\x00\x00WEBP"), id="memoryview"),
        pytest.param(42, id="integer"),
    ],
)
def test_company_rejects_logo_type_coercion(company_model: type[Company], image: object) -> None:
    """Require bytes before Pydantic can coerce strings or mutable buffers."""

    # Arrange
    profile = {"uid": "CHE123456789", "name": "Company", "slug": "company", "logo": image}

    # Act and assert
    with pytest.raises(ValidationError):
        company_model.model_validate(profile)
    with pytest.raises(ValueError, match="Logo"):
        company_model.validate_logo(image)


@pytest.mark.parametrize(
    ("environment", "expected_url"),
    [
        pytest.param("testing", make_url("sqlite+aiosqlite:///:memory:"), id="testing"),
        pytest.param("development", make_url("sqlite+aiosqlite:///./dev.db"), id="development"),
        pytest.param(
            "production",
            URL.create("postgresql+asyncpg", username="solution", password="secret", host="db", port=5432, database="longlink"),
            # Production connections receive schema and TLS configuration.
            id="production",
        ),
    ],
)
async def test_create_engine_selects_database_url_and_options(
    monkeypatch: pytest.MonkeyPatch,
    ca_certificate: str,
    environment: Literal["testing", "development", "production"],
    production_settings: dict[str, str | int],
    expected_url: URL,
) -> None:
    """Use environment-specific database URLs and engine options."""

    # Arrange environment-specific inputs with a real production CA.
    settings = production_settings | {"DATABASE_CERTIFICATE": ca_certificate} if environment == "production" else {"ENV": environment}
    env = Envs.model_validate(settings)

    # Record settings while constructing a real engine without connecting.
    captured: list[dict[str, object]] = []

    def record_create_async_engine(database_url: URL, **kwargs: object) -> AsyncEngine:
        """Record async engine settings and forward them to SQLAlchemy."""

        # Preserve the exact arguments accepted by the real engine factory.
        captured.append(kwargs)
        return create_async_engine(database_url, **kwargs)

    monkeypatch.setattr(database_base, "create_async_engine", record_create_async_engine)

    # Act
    engine = database_base.create_engine(env)

    try:
        # Assert
        assert engine.url == expected_url
        assert engine.sync_engine.hide_parameters is True
        [engine_kwargs] = captured

        # Preserve schema isolation, UTC timestamps, and verified TLS.
        if env.ENV == "production":
            connect_args = engine_kwargs["connect_args"]
            assert isinstance(connect_args, dict)
            server_settings = connect_args["server_settings"]
            assert server_settings["timezone"] == "UTC"
            assert server_settings["search_path"] == '"solution"'
            certificate_context = connect_args["ssl"]
            assert isinstance(certificate_context, ssl.SSLContext)
            assert certificate_context.verify_mode == ssl.CERT_REQUIRED

            # Custom trust must not disable hostname verification.
            assert certificate_context.check_hostname is True
            assert ssl.PEM_cert_to_DER_cert(ca_certificate) in certificate_context.get_ca_certs(binary_form=True)
    finally:
        # Release the real engine even when an assertion fails.
        await engine.dispose()


async def test_concurrent_sessions_share_a_usable_engine_until_disposal() -> None:
    """Share one usable engine and initialize a fresh one after disposal."""

    # Arrange
    database = database_base.Database(Envs(ENV="testing"))

    async def open_session() -> AsyncEngine | AsyncConnection | None:
        """Query through an SDK-managed session and return its public bind."""

        async with database.session() as session:
            result = await session.exec(select(literal(1)))
            assert result.one() == 1
            return session.bind

    try:
        # Act
        first_engine, second_engine = await asyncio.gather(open_session(), open_session())

        # Assert
        assert first_engine is not None
        assert second_engine is first_engine

        # Dispose the cached resources, then verify a later session recreates them.
        await database.dispose()
        fresh_engine = await open_session()
        assert fresh_engine is not None
        assert fresh_engine is not first_engine
    finally:
        await database.dispose()


async def test_session_connects_lazily_and_retries_after_database_connection_failure(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, production_settings: dict[str, str | int]
) -> None:
    """Defer connection failures until the first query and allow a later session to retry."""

    # Arrange
    database_path = tmp_path / "database" / "runtime.db"
    engine = create_async_engine(URL.create("sqlite+aiosqlite", database=str(database_path)))
    database = database_base.Database(Envs.model_validate(production_settings))
    monkeypatch.setattr(database_base, "create_engine", lambda _env: engine)

    try:
        # Opening a non-testing session does not require a working database connection.
        async with database.session() as database_session:
            assert database_session.bind is engine
            with pytest.raises(OperationalError, match="unable to open database file") as error:
                await database_session.scalar(text("SELECT 1"))

        # Preserve the real connection error without discarding the lazy engine.
        assert isinstance(error.value.orig, sqlite3.OperationalError)
        assert error.value.orig.args == ("unable to open database file",)

        # Restore availability and retry through the same Solution-owned engine.
        database_path.parent.mkdir()
        async with database.session() as database_session:
            assert database_session.bind is engine
            assert await database_session.scalar(text("SELECT 1")) == 1
    finally:
        # Release the engine even if a connection or retry assertion fails.
        await database.dispose()


async def test_session_disposes_sqlite_engine_after_schema_initialization_failure(monkeypatch: pytest.MonkeyPatch) -> None:
    """Release SQLite resources when automatic schema creation fails."""

    # Arrange
    engine = database_base.create_engine(Envs(ENV="testing"))
    original_pool = engine.pool
    closed_connections: list[object] = []
    failure = RuntimeError("schema unavailable")

    def fail_schema_creation(_connection: object) -> None:
        """Fail only schema creation inside the real SQLite transaction."""

        # Preserve the exact initialization error for the caller.
        raise failure

    def record_connection_close(connection: object, _record: object) -> None:
        """Observe SQLite connection release through SQLAlchemy's pool event."""

        # Record real pool cleanup without replacing disposal.
        closed_connections.append(connection)

    event.listen(engine.sync_engine, "close", record_connection_close)
    monkeypatch.setattr(SQLModel.metadata, "create_all", fail_schema_creation)
    monkeypatch.setattr(database_base, "create_engine", lambda _env: engine)
    database = database_base.Database(Envs(ENV="testing"))

    try:
        # Act and assert
        with pytest.raises(RuntimeError, match="schema unavailable") as error:
            async with database.session():
                pass
        assert error.value is failure

        # Failed initialization closes its connections and replaces the old pool.
        assert len(closed_connections) == 1
        assert engine.pool is not original_pool
    finally:
        # Release resources even if the disposal regression assertions fail.
        await engine.dispose()


async def test_session_disposes_sqlite_engine_after_initialization_timeout(monkeypatch: pytest.MonkeyPatch) -> None:
    """Clean up cancelled schema initialization and allow the same database to retry."""

    # Arrange
    engine = database_base.create_engine(Envs(ENV="testing"))
    original_pool = engine.pool
    closed_connections: list[object] = []
    schema_started = asyncio.Event()
    schema_release = asyncio.Event()
    schema_connection: AsyncConnection | None = None
    body_entered = False
    initialization_timeout = asyncio.timeout(None)
    database = database_base.Database(Envs(ENV="testing"))

    def record_connection_close(connection: object, _record: object) -> None:
        """Observe real SQLite connection closure without replacing cleanup."""

        # Record disposal through SQLAlchemy's real pool event.
        closed_connections.append(connection)

    async def suspend_schema_creation(connection: AsyncConnection, create_all: object) -> None:
        """Suspend only schema creation after the real connection has opened."""

        # Keep the transaction and all cancellation cleanup real.
        nonlocal schema_connection
        assert create_all == SQLModel.metadata.create_all
        schema_connection = connection
        schema_started.set()
        await schema_release.wait()

    async def open_session() -> None:
        """Apply a real timeout to database initialization before yielding a session."""

        # Leave the deadline unarmed until initialization reaches the suspension.
        nonlocal body_entered
        async with initialization_timeout:
            async with database.session():
                body_entered = True

    event.listen(engine.sync_engine, "close", record_connection_close)

    try:
        # Act with a scoped suspension seam and a bounded diagnostic watchdog.
        with monkeypatch.context() as suspended_initialization:
            suspended_initialization.setattr(database_base, "create_engine", lambda _env: engine)
            suspended_initialization.setattr(AsyncConnection, "run_sync", suspend_schema_creation)
            task = asyncio.create_task(open_session())
            try:
                # Cancel only after schema creation has actually started.
                async with asyncio.timeout(5):
                    await schema_started.wait()
                    initialization_timeout.reschedule(asyncio.get_running_loop().time())

                    # Await the real cancelled initialization task and preserve its timeout error.
                    with pytest.raises(TimeoutError) as error:
                        await task

                # Assert cleanup happened before any test finalizer could dispose the engine.
                assert initialization_timeout.expired()
                assert isinstance(error.value.__cause__, asyncio.CancelledError)
                assert not body_entered
                assert schema_connection is not None
                assert schema_connection.closed
                assert len(closed_connections) == 1
                assert engine.pool is not original_pool
            finally:
                # Reap the initialization task even if a diagnostic assertion fails.
                task.cancel()
                await asyncio.gather(task, return_exceptions=True)

        # Restore schema creation and prove the same Database can initialize and query.
        async with database.session() as database_session:
            assert await database_session.scalar(text("SELECT 1")) == 1
    finally:
        # Release failed and recovered engines even when the test fails.
        await engine.dispose()
        await database.dispose()
