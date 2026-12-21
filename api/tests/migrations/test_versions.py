import pytest
import asyncio
import secrets
import sqlalchemy
import src.operations.organizations
from uuid import UUID, uuid4
from alembic import command
from pathlib import Path
from datetime import UTC, datetime, timedelta
from longlink import LegalForm, PlatformModel
from sqlmodel import col
from factories import create_compute
from src.utils import urls
from dataclasses import dataclass
from src.database import session
from unittest.mock import AsyncMock
from alembic.config import Config
from alembic.script import ScriptDirectory
from tests.conftest import kubernetes_client
from collections.abc import Iterator, AsyncIterator
from src.environments import env
from sqlalchemy.engine import URL
from src.database.types import EncryptedType
from sqlmodel.sql.sqltypes import UTCDateTime
from sqlalchemy.ext.asyncio import AsyncEngine, create_async_engine
from src.database.models.computes import ComputeRegistry
from src.database.models.solutions import Revision, Solution
from src.database.models.registries import RegistryConnection
from src.database.models.organizations import Organization, OrganizationActivity


def test_alembic_migrations_have_single_linear_head() -> None:
    """Keep the platform migration graph linear and predictable."""
    # Load the migration graph without opening a database connection.
    config = Config(str(Path(__file__).resolve().parents[2] / "alembic.ini"))
    script = ScriptDirectory.from_config(config)

    assert len(script.get_bases()) == 1
    assert script.get_heads() == ["20261209_0025"]


@pytest.fixture(
    params=[pytest.param("postgresql", marks=pytest.mark.integration), pytest.param("mysql", marks=pytest.mark.integration), "sqlite"],
)
def migration_urls(request: pytest.FixtureRequest, tmp_path: Path) -> Iterator[str]:
    """Provide a migration URL for each supported production database.

    Yields:
        An isolated SQLite, PostgreSQL, or MySQL async database URL for migration testing.

    """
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


async def test_rotation_at_head_persists_credentials_on_retry(monkeypatch: pytest.MonkeyPatch, migration_urls: str) -> None:
    """Rotate existing credentials even when Alembic has no pending revisions."""
    # Arrange
    monkeypatch.setattr(env, "DATABASE_URL", migration_urls)
    config = Config(str(Path(__file__).parents[2] / "alembic.ini"))
    await asyncio.to_thread(command.upgrade, config, "head")
    await session.dispose_engine()
    try:
        session.get_session()
        compute = await create_compute()
    finally:
        await session.dispose_engine()

    # Act
    monkeypatch.setattr(env, "OLD_ENCRYPTION_KEY", env.ENCRYPTION_KEY)
    monkeypatch.setattr(env, "ENCRYPTION_KEY", secrets.token_urlsafe(48))
    await asyncio.to_thread(command.upgrade, config, "head")
    await asyncio.to_thread(command.upgrade, config, "head")

    # Assert
    database = urls.database(migration_urls)
    engine = create_async_engine(database.url, connect_args=database.connect_args)
    try:
        async with engine.connect() as connection:
            result = await connection.execute(sqlalchemy.text("SELECT kubeconfig, storage_secret_key FROM compute_registries"))
            kubeconfig, secret = result.one()
            current = EncryptedType(env.ENCRYPTION_KEY)
            assert current.process_result_value(kubeconfig, connection.dialect) == compute.kubeconfig
            assert current.process_result_value(secret, connection.dialect) == compute.storage_secret_key
    finally:
        await engine.dispose()


@pytest.fixture
async def company_database(monkeypatch: pytest.MonkeyPatch, migration_urls: str) -> AsyncIterator[tuple[Config, AsyncEngine]]:
    """Create the company directory through migrations and own its engine.

    Yields:
        The migration configuration and isolated database engine.

    """
    monkeypatch.setattr(env, "DATABASE_URL", migration_urls)
    config = Config(str(Path(__file__).parents[2] / "alembic.ini"))
    await asyncio.to_thread(command.upgrade, config, "20261124_0022")
    database = urls.database(migration_urls)
    engine = create_async_engine(database.url, connect_args=database.connect_args, poolclass=sqlalchemy.NullPool)
    try:
        await asyncio.to_thread(command.upgrade, config, "head")
        yield config, engine
    finally:
        await engine.dispose()


@pytest.fixture
def company_profile() -> dict[str, object]:
    """Supply company values that must survive persistence and directory recreation.

    Returns:
        A complete company profile, including binary and structured values.

    """
    return {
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
        "logo": bytes.fromhex("52494646220000005745425056503820160000003001009d012a010001000ec0fe25a400037000000000"),
    }


async def test_company_creation_preserves_values(
    company_database: tuple[Config, AsyncEngine],
    company_profile: dict[str, object],
) -> None:
    """Round-trip full profiles, long slugs, source updates, and legal-form values."""
    # Arrange
    _, engine = company_database
    current = PlatformModel.metadata.tables["companies"]

    # Act
    async with engine.begin() as connection:
        await connection.execute(current.insert().values(**company_profile))
        await connection.execute(
            current.insert().values(
                id=UUID("00000000-0000-4000-8000-000000000003"),
                uid="CHE987654321",
                name="Retained second company",
                slug="x" * 255,
                locations=[],
            ),
        )

    # Assert
    async with engine.begin() as connection:
        result = await connection.execute(current.select().where(current.c.id == company_profile["id"]))
        retained = result.mappings().one()
        for name, value in company_profile.items():
            assert retained[name] == value
        assert retained["source"] is None
        await connection.execute(
            current.update().where(current.c.id == company_profile["id"]).values(source="ch", legal_form=LegalForm.CORPORATION),
        )
        result = await connection.execute(current.select().where(current.c.id == company_profile["id"]))
        updated = result.mappings().one()
        assert updated["source"] == "ch"
        assert updated["legal_form"] is LegalForm.CORPORATION
    async with engine.connect() as connection:
        assert await connection.scalar(sqlalchemy.text("SELECT legal_form FROM companies WHERE ehra = '123'")) == "0106"


async def test_company_creation_matches_schema_contract(company_database: tuple[Config, AsyncEngine]) -> None:
    """Keep bounded strings, the source index, and standalone legal-form codes."""
    # Arrange
    config, engine = company_database

    # Act
    async with engine.connect() as connection:
        columns = await connection.run_sync(lambda sync: sqlalchemy.inspect(sync).get_columns("companies"))
        indexes = await connection.run_sync(lambda sync: sqlalchemy.inspect(sync).get_indexes("companies"))
        foreign_keys = await connection.run_sync(lambda sync: sqlalchemy.inspect(sync).get_foreign_keys("companies"))

        # Assert
        name = next(column for column in columns if column["name"] == "name")
        assert isinstance(name["type"], sqlalchemy.String)
        source = next(column for column in columns if column["name"] == "source")
        assert source["nullable"]
        assert isinstance(source["type"], sqlalchemy.String)
        assert any(index["name"] == "ix_companies_source" and index["column_names"] == ["source"] for index in indexes)
        code = next(column for column in columns if column["name"] == "legal_form")
        assert isinstance(code["type"], sqlalchemy.String)
        assert {"name": name["type"].length, "source": source["type"].length, "legal_form": code["type"].length} == {
            "name": 255,
            "source": 100,
            "legal_form": 4,
        }
        assert not any(
            column["name"] in {"logo_type", "has_logo", "legal_seat", "legal_seat_id", "legal_form_code", "registry_url"}
            for column in columns
        )
        assert not foreign_keys
        assert not await connection.run_sync(lambda sync: sqlalchemy.inspect(sync).has_table("legal_forms"))
        assert not await connection.run_sync(lambda sync: sqlalchemy.inspect(sync).has_table("municipalities"))
    await asyncio.to_thread(command.check, config)


async def test_company_directory_can_be_downgraded_and_recreated(
    company_database: tuple[Config, AsyncEngine],
    company_profile: dict[str, object],
) -> None:
    """Remove a populated directory on rollback and recreate a usable empty schema."""
    # Arrange
    config, engine = company_database
    current = PlatformModel.metadata.tables["companies"]
    async with engine.begin() as connection:
        await connection.execute(current.insert().values(**company_profile))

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
        await connection.execute(current.insert().values(**company_profile))
        result = await connection.execute(current.select())
        recreated = result.mappings().one()
        for name, value in company_profile.items():
            assert recreated[name] == value
        assert recreated["source"] is None


async def test_hibernation_grants_existing_organizations_fresh_grace(monkeypatch: pytest.MonkeyPatch, migration_urls: str) -> None:
    """Preserve tenant allocations and payments while starting a fresh inactivity window."""
    # Arrange
    monkeypatch.setattr(env, "DATABASE_URL", migration_urls)
    config = Config(str(Path(__file__).parents[2] / "alembic.ini"))
    await asyncio.to_thread(command.upgrade, config, "20261201_0023")
    current = PlatformModel.metadata.tables["organizations"]
    retained = {
        "id": uuid4(),
        "name": "Existing tenant",
        "compute_id": uuid4(),
        "created_at": datetime(2026, 1, 1, tzinfo=UTC),
        "updated_at": datetime(2026, 2, 1, tzinfo=UTC),
        "database_state": "available",
        "database_password": secrets.token_urlsafe(32),
        "status": "running",
        "storage_bytes": 7 * 1024**3,
        "compute_ram_bytes": 3 * 1024**3,
        "compute_cpu_millicores": 1750,
        "database_ram_bytes": 2 * 1024**3,
        "database_storage_bytes": 11 * 1024**3,
        "database_cpu_millicores": 1250,
        "stripe_customer_id": "cus_retained",
        "stripe_checkout_id": "cs_retained",
        "stripe_checkout_key": uuid4(),
        "stripe_payment_method_id": "pm_retained",
        "invoice_due_at": datetime(2027, 1, 1, tzinfo=UTC),
        "provisioned_at": datetime(2026, 1, 2, tzinfo=UTC),
    }
    legacy = sqlalchemy.Table("organizations", sqlalchemy.MetaData(), *(sqlalchemy.Column(name, current.c[name].type) for name in retained))
    database = urls.database(migration_urls)
    engine = create_async_engine(database.url, connect_args=database.connect_args, poolclass=sqlalchemy.NullPool)
    try:
        async with engine.begin() as connection:
            await connection.execute(
                PlatformModel.metadata.tables["compute_registries"]
                .insert()
                .values(
                    id=retained["compute_id"],
                    name="Migration compute",
                    cluster_uid="hibernation-cluster",
                    kubeconfig={},
                    gateway_url="https://gateway.example",
                    database_storage_class="local-path",
                    storage_endpoint="https://storage.example",
                    storage_access_key="migration",
                    storage_secret_key=secrets.token_urlsafe(32),
                ),
            )
            await connection.execute(legacy.insert().values(**retained))

        # Act
        started_at = datetime.now(UTC).replace(microsecond=0)
        await asyncio.to_thread(command.upgrade, config, "head")
        finished_at = datetime.now(UTC)

        # Assert
        async with engine.connect() as connection:
            result = await connection.execute(current.select().where(current.c.id == retained["id"]))
            upgraded = result.mappings().one()
            for name, value in retained.items():
                assert upgraded[name] == value
            last_active_at = upgraded["last_active_at"].replace(tzinfo=UTC)
            assert started_at + timedelta(hours=72) <= last_active_at + timedelta(hours=72) <= finished_at + timedelta(hours=72)
            assert upgraded["created_at"] + timedelta(hours=72) < started_at
        await asyncio.to_thread(command.check, config)

        # Sleep and wake states must persist, but cannot be silently lost on rollback.
        for state in ("sleeping", "waking"):
            async with engine.begin() as connection:
                await connection.execute(current.update().where(current.c.id == retained["id"]).values(database_state=state))
            with pytest.raises(RuntimeError, match="Wake sleeping Organizations"):
                await asyncio.to_thread(command.downgrade, config, "20261201_0023")
            async with engine.connect() as connection:
                result = await connection.execute(current.select().where(current.c.id == retained["id"]))
                assert result.mappings().one()["database_state"] == state

        # Resumed databases can roll back and upgrade without losing retained values.
        async with engine.begin() as connection:
            await connection.execute(current.update().where(current.c.id == retained["id"]).values(database_state="available"))
        await asyncio.to_thread(command.downgrade, config, "20261201_0023")
        async with engine.connect() as connection:
            result = await connection.execute(legacy.select().where(legacy.c.id == retained["id"]))
            assert dict(result.mappings().one()) == retained
        await asyncio.to_thread(command.upgrade, config, "head")
        await asyncio.to_thread(command.check, config)
    finally:
        await engine.dispose()


@pytest.fixture
async def _mysql_migration_session(monkeypatch: pytest.MonkeyPatch, mysql_url: URL) -> AsyncIterator[None]:
    """Own application sessions bound to the real migrated MySQL database.

    Yields:
        Control while production sessions use the isolated migrated database.

    """
    migration_url = mysql_url.set(drivername="mysql+aiomysql", query={"ssl-mode": "DISABLED"}).render_as_string(hide_password=False)
    monkeypatch.setattr(env, "DATABASE_URL", migration_url)
    config = Config(str(Path(__file__).parents[2] / "alembic.ini"))
    await session.dispose_engine()
    try:
        await asyncio.to_thread(command.upgrade, config, "head")
        session.get_session()
        yield
    finally:
        await session.dispose_engine()


@dataclass
class RegistryDeletionScenario:
    """Identify both tenants and their persisted release graph."""

    compute: ComputeRegistry
    removed: Organization
    sibling: Organization
    sibling_registry: RegistryConnection
    active_solution: Solution
    deleted_solution: Solution
    sibling_solution: Solution
    sibling_revisions: list[Revision]


@pytest.fixture
async def registry_deletion_scenario(_mysql_migration_session: None) -> RegistryDeletionScenario:
    """Seed active and deleted releases with registry references for two tenants.

    Returns:
        Committed records whose survival or deletion the test observes.

    """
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
    return RegistryDeletionScenario(
        compute=compute,
        removed=removed,
        sibling=sibling,
        sibling_registry=sibling_registry,
        active_solution=active_solution,
        deleted_solution=deleted_solution,
        sibling_solution=sibling_solution,
        sibling_revisions=sibling_revisions,
    )


@pytest.mark.integration
async def test_mysql_organization_deletion_removes_registry_backed_revisions(
    monkeypatch: pytest.MonkeyPatch,
    registry_deletion_scenario: RegistryDeletionScenario,
) -> None:
    """Delete retained releases on migrated MySQL without touching another tenant."""
    # Arrange
    scenario = registry_deletion_scenario
    namespace_cleanup = AsyncMock()
    storage_cleanup = AsyncMock()
    monkeypatch.setattr(src.operations.organizations.client, "api", AsyncMock(return_value=kubernetes_client()))
    monkeypatch.setattr(src.operations.organizations.namespace, "delete", namespace_cleanup)
    monkeypatch.setattr(src.operations.organizations.Storage, "delete", storage_cleanup)

    # Act through the real deletion lease, cleanup workflow, and final transaction.
    await src.operations.organizations.delete(scenario.removed.id)

    # Assert only the sibling's releases, credentials, and pointers survive.
    async with session.session_scope() as connection:
        result = await connection.scalars(sqlalchemy.select(col(Organization.id)))
        assert set(result) == {scenario.sibling.id}
        result = await connection.scalars(sqlalchemy.select(col(Solution.id)))
        assert set(result) == {scenario.sibling_solution.id}
        result = await connection.scalars(sqlalchemy.select(col(RegistryConnection.id)))
        assert set(result) == {scenario.sibling_registry.id}
        result = await connection.scalars(sqlalchemy.select(col(Revision.id)))
        assert set(result) == {revision.id for revision in scenario.sibling_revisions}
        retained = await connection.get(Solution, scenario.sibling_solution.id)
        assert retained is not None
        assert retained.desired_revision_id == scenario.sibling_revisions[2].id
        assert retained.deployed_revision_id == scenario.sibling_revisions[1].id
        assert await connection.get(OrganizationActivity, scenario.removed.id) is None
        assert await connection.get(ComputeRegistry, scenario.compute.id) is not None
    assert [call.args[1] for call in namespace_cleanup.await_args_list] == [
        f"longlink-compute-{scenario.removed.id.hex}",
        f"longlink-database-{scenario.removed.id.hex}",
    ]
    storage_cleanup.assert_awaited_once()
    assert storage_cleanup.await_args is not None
    organization_id, solution_ids = storage_cleanup.await_args.args
    assert organization_id == scenario.removed.id
    assert set(solution_ids) == {scenario.active_solution.id, scenario.deleted_solution.id}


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
    current = PlatformModel.metadata.tables["invoices"]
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
    monkeypatch: pytest.MonkeyPatch,
    migration_urls: str,
    pricing_version: int,
) -> None:
    """Refuse a rollback that would reinterpret allocation snapshots as legacy metered usage."""
    # Arrange
    monkeypatch.setattr(env, "DATABASE_URL", migration_urls)
    config = Config(str(Path(__file__).parents[2] / "alembic.ini"))
    await asyncio.to_thread(command.upgrade, config, "head")
    database = urls.database(migration_urls)
    engine = create_async_engine(database.url, connect_args=database.connect_args, poolclass=sqlalchemy.NullPool)
    invoices = PlatformModel.metadata.tables["invoices"]
    cpu_millicores = 500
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
                    cpu_millicores=cpu_millicores,
                    pricing_version=pricing_version,
                ),
            )

        # Act
        with pytest.raises(RuntimeError, match="Allocation invoices must be archived"):
            await asyncio.to_thread(command.downgrade, config, "20261120_0020")

        # Assert
        async with engine.connect() as connection:
            result = await connection.execute(invoices.select())
            retained = result.mappings().one()
            assert retained["pricing_version"] == pricing_version
            assert retained["cpu_millicores"] == cpu_millicores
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
    database_size_mib = 5000
    now = datetime(2026, 11, 1, tzinfo=UTC)
    current = PlatformModel.metadata.tables["organizations"]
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
                PlatformModel.metadata.tables["compute_registries"]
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
                ),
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
                        database_size_mib=database_size_mib,
                        storage_quota_bytes=3 * 1024**3 + 7,
                    ),
                )
            for index, deleted in enumerate([False, False, False, True]):
                await connection.execute(
                    PlatformModel.metadata.tables["solutions"]
                    .insert()
                    .values(
                        organization_id=running_id,
                        name=f"Solution {index}",
                        secrets={},
                        status="running",
                        deleted_at=now if deleted else None,
                    ),
                )

        # Act
        await asyncio.to_thread(command.upgrade, config, "head")

        # Assert
        async with engine.connect() as connection:
            result = await connection.execute(current.select().where(current.c.id == running_id))
            running = result.mappings().one()
            assert running["storage_bytes"] == 3 * 1024**3 + 7
            assert running["database_storage_bytes"] == database_size_mib * 1024**2
            assert running["compute_ram_bytes"] == 2 * 1024**3
            assert {key: running[key] for key in ("compute_cpu_millicores", "database_cpu_millicores")} == {
                "compute_cpu_millicores": 3500,
                "database_cpu_millicores": 1000,
            }
            assert running["database_ram_bytes"] == 1024**3
            assert running["provisioned_at"] is not None
            result = await connection.execute(current.select().where(current.c.id == failed_id))
            failed = result.mappings().one()
            assert {key: failed[key] for key in ("compute_cpu_millicores", "compute_ram_bytes")} == {
                "compute_cpu_millicores": 1500,
                "compute_ram_bytes": 1024**3,
            }
            assert failed["provisioned_at"] is None
            result = await connection.execute(sqlalchemy.select(PlatformModel.metadata.tables["operations"].c.target_id))
            assert set(result.scalars()) == {running_id, failed_id}

        # Act
        await asyncio.to_thread(command.downgrade, config, "20261120_0020")

        # Assert
        async with engine.connect() as connection:
            result = await connection.execute(legacy.select())
            restored = result.mappings().all()
            assert sorted(row["id"] for row in restored) == sorted([running_id, failed_id, deleted_id])
            assert all(row["database_size_mib"] == database_size_mib and row["storage_quota_bytes"] == 3 * 1024**3 + 7 for row in restored)
    finally:
        await engine.dispose()
