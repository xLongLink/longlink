import pytest
import asyncio
import secrets
import sqlalchemy
import sqlalchemy.exc
import src.operations.organizations
from uuid import UUID, uuid4
from alembic import command
from fastapi import HTTPException
from pathlib import Path
from conftest import DatabaseKubernetes
from datetime import UTC, datetime
from longlink import LegalForm
from pydantic import ValidationError
from factories import create_compute
from src.utils import urls
from src.database import models, session
from unittest.mock import AsyncMock
from alembic.config import Config
from alembic.script import ScriptDirectory
from collections.abc import Iterator
from src.environments import env
from sqlalchemy.engine import URL
from src.models.companies import CompanyProfile, CompanySummary
from sqlmodel.sql.sqltypes import UTCDateTime
from src.database.services import companies
from src.models.pagination import Pagination
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from src.routes.v1.companies import get_company_logo
from src.database.models.solutions import Revision, Solution
from src.database.models.registries import RegistryConnection
from src.database.models.organizations import Organization, OrganizationActivity

pytestmark = pytest.mark.no_db


def test_alembic_migrations_have_single_linear_head() -> None:
    """Keep the platform migration graph linear and predictable."""

    # Load the migration graph without opening a database connection.
    config = Config()
    config.set_main_option("script_location", str(Path(__file__).resolve().parents[2] / "alembic"))
    script = ScriptDirectory.from_config(config)

    assert len(script.get_bases()) == 1
    assert script.get_heads() == ["20261201_0023"]


@pytest.fixture(
    params=[pytest.param("postgresql", marks=pytest.mark.integration), pytest.param("mysql", marks=pytest.mark.integration), "sqlite"]
)
def migration_urls(request: pytest.FixtureRequest, tmp_path: Path) -> Iterator[str]:
    """Provide a migration URL for each supported production database."""

    # Resolve isolated databases lazily so SQLite-only runs never need Docker.
    if request.param == "postgresql":
        url: URL = request.getfixturevalue("postgres_url")
        yield url.set(drivername="postgresql+asyncpg", query={"ssl": "disable"}).render_as_string(hide_password=False)
    elif request.param == "mysql":
        url = request.getfixturevalue("mysql_url")
        yield url.set(drivername="mysql+aiomysql", query={"ssl-mode": "DISABLED"}).render_as_string(hide_password=False)
    else:
        # SQLite migration tests own a separate temporary database file.
        path = tmp_path / "migration.db"
        yield f"sqlite+aiosqlite:///{path}"


def test_migrations_execute_and_match_current_metadata(monkeypatch: pytest.MonkeyPatch, migration_urls: str) -> None:
    """Upgrade each production backend and check model parity."""

    # Apply the real migration graph without precreating tables from model metadata.
    monkeypatch.setattr(env, "DATABASE_URL", migration_urls)
    config = Config(str(Path(__file__).resolve().parents[2] / "alembic.ini"))
    command.upgrade(config, "head")
    command.check(config)


async def test_company_creation_preserves_public_profiles_and_images(monkeypatch: pytest.MonkeyPatch, migration_urls: str) -> None:
    """Create usable company profiles and images, then remove and recreate the directory."""

    # Arrange
    monkeypatch.setattr(env, "DATABASE_URL", migration_urls)
    config = Config(str(Path(__file__).parents[2] / "alembic.ini"))
    await asyncio.to_thread(command.upgrade, config, "20261124_0022")
    current = models.metadata.tables["companies"]
    image = bytes.fromhex("52494646220000005745425056503820160000003001009d012a010001000ec0fe25a400037000000000")
    profile = {
        "id": UUID("00000000-0000-4000-8000-000000000002"),
        "uid": "CHE123456789",
        "name": "Retained company",
        "slug": "retained-company-123",
        "ehra": "123",
        "email": "contact@example.com",
        "phone": "+41 44 123 45 67",
        "canton": "ZH",
        "sector": "Technology",
        "address": "Bahnhofstrasse 1, 8001 Zürich",
        "website": "https://example.com/",
        "legal_form": None,
        "description": "Retained description",
        "locations": [{"kind": "office", "address": "Bundesplatz 1, 3011 Bern"}],
        "logo": image,
    }
    database = urls.database(migration_urls)
    engine = create_async_engine(database.url, connect_args=database.connect_args, poolclass=sqlalchemy.NullPool)

    try:
        # Act
        await asyncio.to_thread(command.upgrade, config, "head")
        async with engine.begin() as connection:
            await connection.execute(current.insert().values(**profile))
            await connection.execute(
                current.insert().values(
                    id=UUID("00000000-0000-4000-8000-000000000003"),
                    uid="CHE987654321",
                    name="Retained second company",
                    slug="x" * 255,
                    locations=[],
                )
            )

        # Assert
        async with engine.begin() as connection:
            result = await connection.execute(current.select().where(current.c.id == profile["id"]))
            retained = result.mappings().one()
            for name, value in profile.items():
                assert retained[name] == value
            assert retained["source"] is None
            columns = await connection.run_sync(lambda sync: sqlalchemy.inspect(sync).get_columns("companies"))
            name = next(column for column in columns if column["name"] == "name")
            assert isinstance(name["type"], sqlalchemy.String)
            assert name["type"].length == 255
            assert not any(column["name"] in {"logo_type", "has_logo"} for column in columns)
            source = next(column for column in columns if column["name"] == "source")
            assert source["nullable"]
            assert isinstance(source["type"], sqlalchemy.String)
            assert source["type"].length == 100
            indexes = await connection.run_sync(lambda sync: sqlalchemy.inspect(sync).get_indexes("companies"))
            assert any(index["name"] == "ix_companies_source" and index["column_names"] == ["source"] for index in indexes)
            await connection.execute(current.update().where(current.c.id == profile["id"]).values(source="ch"))
        sessions = async_sessionmaker(engine)
        async with sessions() as company_session:
            company = await companies.detail(company_session, "123")
            assert company.source == "ch"
            assert "source" not in CompanySummary.model_validate(company).model_dump()
            assert "source" not in CompanyProfile.model_validate(company).model_dump()
            public = CompanyProfile.model_validate(company)
            assert public.model_dump(mode="json")["ehra"] == "123"
            assert public.legal_form is None
            assert public.registry_url == "https://www.zefix.admin.ch/en/search/entity/list/firm/123"
            assert public.website == "https://example.com/"
            assert public.canton == "ZH"
            assert public.address == "Bahnhofstrasse 1, 8001 Zürich"
            assert [location.model_dump(exclude_none=True) for location in public.locations] == [
                {"kind": "office", "address": "Bundesplatz 1, 3011 Bern"}
            ]
            assert "legal_seat" not in public.model_dump()
            assert "legal_form_code" not in public.model_dump()
            assert public.slug == profile["slug"]
            assert public.logo == "/api/v1/companies/retained-company-123/logo"
            assert public.model_dump(mode="json")["logo"] == public.logo
            assert "logo_url" not in public.model_dump(mode="json")
            summary_input = public.model_dump(exclude={"logo"}) | {"logo_url": public.logo}
            assert CompanySummary.model_validate(summary_input | {"name": "x" * 255}).name == "x" * 255
            with pytest.raises(ValidationError, match="name"):
                CompanySummary.model_validate(summary_input | {"name": "x" * 256})
            assert CompanySummary.model_validate(summary_input | {"slug": "x" * 255}).slug == "x" * 255
            for slug in ("", "x" * 256):
                with pytest.raises(ValidationError, match="slug"):
                    CompanySummary.model_validate(summary_input | {"slug": slug})
            website = "https://example.com/" + "x" * 235
            assert CompanySummary.model_validate(summary_input | {"website": website}).website == website
            assert CompanySummary.model_validate(summary_input | {"website": "https://example.com"}).website == "https://example.com/"
            for invalid_website in (website + "x", "https://" + ".".join(["a" * 60] * 4) + ".com"):
                with pytest.raises(ValidationError, match="website"):
                    CompanySummary.model_validate(summary_input | {"website": invalid_website})
            with pytest.raises(sqlalchemy.exc.InvalidRequestError):
                _ = company.logo
            pagination = Pagination(page_size=1)
            page, total = await companies.fetch(company_session, pagination, "Retained")
            assert total == 2
            assert len(page) == 1
            assert CompanyProfile.model_validate(page[0]).logo == public.logo
            pagination = Pagination(page=2, page_size=1)
            page, total = await companies.fetch(company_session, pagination, "Retained")
            assert total == 2
            assert [company.slug for company in page] == ["x" * 255]
            assert CompanySummary.model_validate(page[0]).logo is None
            assert CompanyProfile.model_validate(page[0]).registry_url is None
            with pytest.raises(sqlalchemy.exc.InvalidRequestError):
                _ = page[0].logo
            assert await companies.logo(company_session, public.slug) == image
            response = await get_company_logo(public.slug, company_session)
            assert response.body == image
            assert response.headers["content-type"] == "image/webp"
            assert response.headers["x-content-type-options"] == "nosniff"
            with pytest.raises(HTTPException) as rejected:
                await companies.logo(company_session, page[0].slug)
            assert rejected.value.status_code == 404

        # Resolve a verified legal form code while retaining the full address.
        async with engine.begin() as connection:
            await connection.execute(current.update().where(current.c.id == profile["id"]).values(legal_form=LegalForm.CORPORATION))
        # Reference resolution must not add per-company queries.
        statements: list[str] = []

        def record_query(
            _connection: sqlalchemy.Connection,
            _cursor: object,
            statement: str,
            _parameters: object,
            _context: sqlalchemy.ExecutionContext,
            _executemany: bool,
        ) -> None:
            """Record database round trips without replacing query execution."""

            statements.append(statement)

        sqlalchemy.event.listen(engine.sync_engine, "before_cursor_execute", record_query)
        try:
            async with sessions() as company_session:
                company = await companies.detail(company_session, profile["slug"])
                page, total = await companies.fetch(company_session, Pagination(page_size=2), "Retained")
                with pytest.raises(sqlalchemy.exc.InvalidRequestError):
                    _ = company.logo
        finally:
            sqlalchemy.event.remove(engine.sync_engine, "before_cursor_execute", record_query)
        assert len(statements) == 3
        assert all("legal_forms" not in statement and "municipalities" not in statement for statement in statements)

        # Detached serialization proves references never require implicit asynchronous I/O.
        public = CompanyProfile.model_validate(company)
        assert public.model_dump(mode="json")["legal_form"] == "Corporation (Ltd)"
        assert public.legal_form == "Corporation (Ltd)"
        assert public.canton == "ZH"
        assert public.address == "Bahnhofstrasse 1, 8001 Zürich"
        assert company.legal_form is LegalForm.CORPORATION
        assert company.address == "Bahnhofstrasse 1, 8001 Zürich"
        assert total == 2
        assert CompanyProfile.model_validate(page[0]).legal_form == "Corporation (Ltd)"
        assert CompanyProfile.model_validate(page[1]).legal_form is None
        # Store enum values as ordinary strings without reference tables or foreign keys.
        async with engine.connect() as connection:
            assert await connection.scalar(sqlalchemy.text("SELECT legal_form FROM companies WHERE ehra = '123'")) == "0106"
            assert not await connection.run_sync(lambda sync: sqlalchemy.inspect(sync).has_table("legal_forms"))
            assert not await connection.run_sync(lambda sync: sqlalchemy.inspect(sync).has_table("municipalities"))
            columns = await connection.run_sync(lambda sync: sqlalchemy.inspect(sync).get_columns("companies"))
            code = next(column for column in columns if column["name"] == "legal_form")
            assert isinstance(code["type"], sqlalchemy.String)
            assert code["type"].length == 4
            assert not any(column["name"] in {"legal_seat", "legal_seat_id", "legal_form_code", "registry_url"} for column in columns)
            foreign_keys = await connection.run_sync(lambda sync: sqlalchemy.inspect(sync).get_foreign_keys("companies"))
            assert not foreign_keys

        await asyncio.to_thread(command.check, config)

        # Act
        await asyncio.to_thread(command.downgrade, config, "20261124_0022")

        # Assert
        async with engine.connect() as connection:
            assert not await connection.run_sync(lambda sync: sqlalchemy.inspect(sync).has_table("companies"))
            assert not await connection.run_sync(lambda sync: sqlalchemy.inspect(sync).has_table("legal_forms"))
            assert not await connection.run_sync(lambda sync: sqlalchemy.inspect(sync).has_table("municipalities"))

        # Act
        await asyncio.to_thread(command.upgrade, config, "head")

        # Assert
        await asyncio.to_thread(command.check, config)
        async with engine.connect() as connection:
            count = await connection.scalar(sqlalchemy.select(sqlalchemy.func.count()).select_from(current))
            assert count == 0
        async with engine.begin() as connection:
            await connection.execute(current.insert().values(**profile))
            result = await connection.execute(current.select())
            recreated = result.mappings().one()
            for name, value in profile.items():
                assert recreated[name] == value
            assert recreated["source"] is None
    finally:
        await engine.dispose()


@pytest.mark.integration
async def test_mysql_organization_deletion_removes_registry_backed_revisions(monkeypatch: pytest.MonkeyPatch, mysql_url: URL) -> None:
    """Delete retained releases on migrated MySQL without touching another tenant."""

    # Arrange the actual migrated schema and bind every application session to it.
    migration_url = mysql_url.set(drivername="mysql+aiomysql", query={"ssl-mode": "DISABLED"}).render_as_string(hide_password=False)
    monkeypatch.setattr(env, "DATABASE_URL", migration_url)
    config = Config(str(Path(__file__).parents[2] / "alembic.ini"))
    await asyncio.to_thread(command.upgrade, config, "head")
    database = urls.database(migration_url)
    engine = create_async_engine(
        database.url, connect_args=database.connect_args, poolclass=sqlalchemy.NullPool, isolation_level="READ COMMITTED"
    )
    monkeypatch.setattr(session, "Session", async_sessionmaker(engine, expire_on_commit=False))
    namespace_cleanup = AsyncMock()
    storage_cleanup = AsyncMock()
    monkeypatch.setattr(src.operations.organizations, "Kubernetes", DatabaseKubernetes)
    monkeypatch.setattr(src.operations.organizations.utils, "delete_namespace", namespace_cleanup)
    monkeypatch.setattr(src.operations.organizations.Storage, "delete", storage_cleanup)

    try:
        compute = await create_compute()
        removed = Organization(name="Removed tenant", compute_id=compute.id, deleted_at=datetime.now(UTC))
        sibling = Organization(name="Retained tenant", compute_id=compute.id)
        removed_registry = RegistryConnection(organization_id=removed.id, username="removed", credential=secrets.token_urlsafe(32))
        sibling_registry = RegistryConnection(organization_id=sibling.id, username="retained", credential=secrets.token_urlsafe(32))
        active_solution = Solution(organization_id=removed.id, name="Active release", secrets={})
        deleted_solution = Solution(organization_id=removed.id, name="Retained tombstone", secrets={}, deleted_at=datetime.now(UTC))
        sibling_solution = Solution(organization_id=sibling.id, name="Sibling release", secrets={})
        sibling_revisions: list[Revision] = []
        async with session.session_scope() as connection:
            connection.add_all([removed, sibling])
            await connection.flush()
            connection.add_all([removed_registry, sibling_registry, active_solution, deleted_solution, sibling_solution])
            await connection.flush()
            for solution, registry in (
                (active_solution, removed_registry),
                (deleted_solution, removed_registry),
                (sibling_solution, sibling_registry),
            ):
                revisions = [
                    Revision(
                        solution_id=solution.id,
                        registry_connection_id=registry.id,
                        image=f"ghcr.io/example/app@sha256:{index:064x}",
                        envs={},
                    )
                    for index in range(3)
                ]
                connection.add_all(revisions)
                await connection.flush()
                solution.desired_revision_id = revisions[2].id
                solution.deployed_revision_id = revisions[1].id
                if solution.id == sibling_solution.id:
                    sibling_revisions = revisions
            await connection.commit()

        # Act through the real deletion lease, cleanup workflow, and final transaction.
        await src.operations.organizations.delete(removed.id)

        # Assert only the sibling's releases, credentials, and pointers survive.
        async with session.session_scope() as connection:
            result = await connection.scalars(sqlalchemy.select(Organization.id))
            assert set(result) == {sibling.id}
            result = await connection.scalars(sqlalchemy.select(Solution.id))
            assert set(result) == {sibling_solution.id}
            result = await connection.scalars(sqlalchemy.select(RegistryConnection.id))
            assert set(result) == {sibling_registry.id}
            result = await connection.scalars(sqlalchemy.select(Revision.id))
            assert set(result) == {revision.id for revision in sibling_revisions}
            retained = await connection.get(Solution, sibling_solution.id)
            assert retained is not None
            assert retained.desired_revision_id == sibling_revisions[2].id
            assert retained.deployed_revision_id == sibling_revisions[1].id
            assert await connection.get(OrganizationActivity, removed.id) is None
            assert await connection.get(models.computes.ComputeRegistry, compute.id) is not None
        assert namespace_cleanup.await_count == 2
        storage_cleanup.assert_awaited_once()
        organization_id, solution_ids = storage_cleanup.await_args.args
        assert organization_id == removed.id
        assert set(solution_ids) == {active_solution.id, deleted_solution.id}
    finally:
        await engine.dispose()


async def test_invoice_timestamp_cleanup_preserves_billing_snapshots(monkeypatch: pytest.MonkeyPatch, migration_urls: str) -> None:
    """Keep retained usage and Stripe references intact through timestamp removal and rollback."""

    # Arrange
    monkeypatch.setattr(env, "DATABASE_URL", migration_urls)
    config = Config(str(Path(__file__).parents[2] / "alembic.ini"))
    await asyncio.to_thread(command.upgrade, config, "20261108_0017")
    snapshot = {
        "id": UUID("00000000-0000-4000-8000-000000000001"),
        "customer_id": "cus_retained",
        "organization_id": None,
        "stripe_invoice_id": "in_retained",
        "issued_at": datetime(2026, 11, 2, tzinfo=UTC),
        "period_end": datetime(2026, 11, 1, tzinfo=UTC),
        "users": 7,
        "storage_bytes": 2**33,
        "database_bytes": 2**32,
    }
    current = models.metadata.tables["invoices"]
    invoices = sqlalchemy.Table(
        "invoices",
        sqlalchemy.MetaData(),
        *(sqlalchemy.Column(name, current.c[name].type) for name in snapshot),
        sqlalchemy.Column("measured_at", UTCDateTime()),
    )
    database = urls.database(migration_urls)
    engine = create_async_engine(database.url, connect_args=database.connect_args, poolclass=sqlalchemy.NullPool)

    try:
        async with engine.begin() as connection:
            await connection.execute(invoices.insert().values(**snapshot, measured_at=datetime(2026, 11, 1, 1, tzinfo=UTC)))

        # Act
        await asyncio.to_thread(command.upgrade, config, "head")

        # Assert
        async with engine.connect() as connection:
            result = await connection.execute(current.select())
            assert dict(result.mappings().one()) == {**snapshot, "pricing_version": 1, "ram_bytes": 0, "cpu_millicores": 0}

        # Act
        await asyncio.to_thread(command.downgrade, config, "20261108_0017")

        # Assert
        async with engine.connect() as connection:
            result = await connection.execute(invoices.select())
            restored = dict(result.mappings().one())
            assert restored.pop("measured_at") is not None
            assert restored == snapshot

        # Act
        await asyncio.to_thread(command.upgrade, config, "head")

        # Assert
        await asyncio.to_thread(command.check, config)
        async with engine.connect() as connection:
            result = await connection.execute(current.select())
            assert dict(result.mappings().one()) == {**snapshot, "pricing_version": 1, "ram_bytes": 0, "cpu_millicores": 0}
    finally:
        await engine.dispose()


@pytest.mark.parametrize("pricing_version", [2, 3])
async def test_downgrade_rejects_allocation_invoices_without_losing_charges(
    monkeypatch: pytest.MonkeyPatch, migration_urls: str, pricing_version: int
) -> None:
    """Refuse a rollback that would reinterpret allocation snapshots as legacy metered usage."""

    # Arrange
    monkeypatch.setattr(env, "DATABASE_URL", migration_urls)
    config = Config(str(Path(__file__).parents[2] / "alembic.ini"))
    await asyncio.to_thread(command.upgrade, config, "head")
    database = urls.database(migration_urls)
    engine = create_async_engine(database.url, connect_args=database.connect_args, poolclass=sqlalchemy.NullPool)
    invoices = models.metadata.tables["invoices"]
    try:
        async with engine.begin() as connection:
            await connection.execute(
                invoices.insert().values(
                    customer_id="cus_allocation",
                    period_end=datetime(2026, 11, 1, tzinfo=UTC),
                    users=0,
                    ram_bytes=512 * 1024**2,
                    storage_bytes=2 * 1024**3,
                    database_bytes=0,
                    cpu_millicores=500,
                    pricing_version=pricing_version,
                )
            )

        # Act
        with pytest.raises(RuntimeError, match="Allocation invoices must be archived"):
            await asyncio.to_thread(command.downgrade, config, "20261120_0020")

        # Assert
        async with engine.connect() as connection:
            result = await connection.execute(invoices.select())
            retained = result.mappings().one()
            assert retained["pricing_version"] == pricing_version
            assert retained["cpu_millicores"] == 500
            assert retained["ram_bytes"] == 512 * 1024**2
            assert retained["storage_bytes"] == 2 * 1024**3

        # Later migrations may already have rolled back before the allocation guard refuses.
        await asyncio.to_thread(command.upgrade, config, "head")
        await asyncio.to_thread(command.check, config)
    finally:
        await engine.dispose()


async def test_independent_allocations_preserve_legacy_capacity_and_billing(monkeypatch: pytest.MonkeyPatch, migration_urls: str) -> None:
    """Split independent pools without losing legacy disk capacity or provisioning state."""

    # Arrange
    monkeypatch.setattr(env, "DATABASE_URL", migration_urls)
    config = Config(str(Path(__file__).parents[2] / "alembic.ini"))
    await asyncio.to_thread(command.upgrade, config, "20261120_0020")
    database = urls.database(migration_urls)
    engine = create_async_engine(database.url, connect_args=database.connect_args, poolclass=sqlalchemy.NullPool)
    compute_id = uuid4()
    running_id = uuid4()
    failed_id = uuid4()
    deleted_id = uuid4()
    now = datetime(2026, 11, 1, tzinfo=UTC)
    current = models.metadata.tables["organizations"]
    legacy = sqlalchemy.Table(
        "organizations",
        sqlalchemy.MetaData(),
        *(
            sqlalchemy.Column(name, current.c[name].type)
            for name in (
                "id",
                "name",
                "compute_id",
                "database_password",
                "database_state",
                "status",
                "created_at",
                "updated_at",
                "deleted_at",
            )
        ),
        sqlalchemy.Column("database_size_mib", sqlalchemy.Integer()),
        sqlalchemy.Column("storage_quota_bytes", sqlalchemy.BigInteger()),
    )
    try:
        async with engine.begin() as connection:
            await connection.execute(
                models.metadata.tables["compute_registries"]
                .insert()
                .values(
                    id=compute_id,
                    name="Migration compute",
                    cluster_uid="migration-cluster",
                    kubeconfig={},
                    gateway_url="https://gateway.example",
                    database_storage_class="local-path",
                    storage_endpoint="https://storage.example",
                    storage_access_key="migration",
                    storage_secret_key=secrets.token_urlsafe(32),
                )
            )
            for organization_id, status, deleted_at in (
                (running_id, "running", None),
                (failed_id, "failed", None),
                (deleted_id, "running", now),
            ):
                await connection.execute(
                    legacy.insert().values(
                        id=organization_id,
                        name=str(organization_id),
                        compute_id=compute_id,
                        database_password=secrets.token_urlsafe(32),
                        database_state="failed",
                        status=status,
                        created_at=now,
                        updated_at=now,
                        deleted_at=deleted_at,
                        database_size_mib=5000,
                        storage_quota_bytes=3 * 1024**3 + 7,
                    )
                )
            for index in range(4):
                await connection.execute(
                    models.metadata.tables["solutions"]
                    .insert()
                    .values(
                        organization_id=running_id,
                        name=f"Solution {index}",
                        secrets={},
                        status="running",
                        deleted_at=now if index == 3 else None,
                    )
                )

        # Act
        await asyncio.to_thread(command.upgrade, config, "head")

        # Assert
        async with engine.connect() as connection:
            result = await connection.execute(current.select().where(current.c.id == running_id))
            running = result.mappings().one()
            assert running["storage_bytes"] == 3 * 1024**3 + 7
            assert running["database_storage_bytes"] == 5000 * 1024**2
            assert running["compute_cpu_millicores"] == 3500
            assert running["compute_ram_bytes"] == 2 * 1024**3
            assert running["database_cpu_millicores"] == 1000
            assert running["database_ram_bytes"] == 1024**3
            assert running["provisioned_at"] is not None
            result = await connection.execute(current.select().where(current.c.id == failed_id))
            failed = result.mappings().one()
            assert failed["compute_cpu_millicores"] == 1500
            assert failed["compute_ram_bytes"] == 1024**3
            assert failed["provisioned_at"] is None
            result = await connection.execute(sqlalchemy.select(models.metadata.tables["operations"].c.target_id))
            assert set(result.scalars()) == {running_id, failed_id}

        # Act
        await asyncio.to_thread(command.downgrade, config, "20261120_0020")

        # Assert
        async with engine.connect() as connection:
            result = await connection.execute(legacy.select())
            restored = result.mappings().all()
            assert len(restored) == 3
            assert all(row["database_size_mib"] == 5000 and row["storage_quota_bytes"] == 3 * 1024**3 + 7 for row in restored)
    finally:
        await engine.dispose()
