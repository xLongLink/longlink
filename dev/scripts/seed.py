import httpx2
import asyncio
import logging
import secrets
import argparse
from uuid import UUID
from pathlib import Path
from datetime import UTC, datetime
from longlink import Company, CompanyDB, LegalForm
from pydantic import Field
from sqlmodel import col
from src.utils import stripe
from sqlalchemy import select
from src.database import session
from src.operations import invoices
from src.environments import env
from src.models.roles import OrganizationRoles
from src.models.users import UserOrganizationMembership
from pydantic_settings import BaseSettings, SettingsConfigDict
from src.models.computes import ComputeRegistryResponse
from src.models.resources import OrganizationIdentity, OrganizationSolutionSummary
from src.database.services import users, payments, invitations, organizations
from src.models.operations import OperationResponse
from src.models.pagination import Page
from src.models.organizations import OrganizationInvitationCreate
from src.database.models.invoices import Invoice
from src.database.models.association import UserOrganization
from src.database.models.organizations import Organization

API_ENVIRONMENT = Path(__file__).resolve().parents[2] / "api" / ".env"
DEVELOPMENT_COMPUTE = "development compute"
DEVELOPMENT_ORGANIZATION = "ACME Ink"
INVITED_ORGANIZATION = "ACME Studio"
SAMPLE_SOLUTION = "sample"


class SeedSettings(BaseSettings):
    """Define the local development API and infrastructure registration."""

    # API connection
    API_URL: str = "http://127.0.0.1:8000"

    # Compute registry
    KUBECONFIG: Path = Path(__file__).resolve().parents[1] / "kubeconfig.yaml"

    # Sample release configuration
    SAMPLE_ENVS: dict[str, str] = Field(default_factory=lambda: {"REQUIRED": "development"})

    model_config = SettingsConfigDict(env_file=API_ENVIRONMENT, env_file_encoding="utf-8", extra="ignore")


async def development_compute(client: httpx2.AsyncClient) -> ComputeRegistryResponse | None:
    """Return the local development Compute when registered."""

    response = await client.get("/api/v1/computes", params={"page_size": 100})
    response.raise_for_status()
    computes = Page[ComputeRegistryResponse].model_validate(response.json()).items
    return next((compute for compute in computes if compute.name == DEVELOPMENT_COMPUTE), None)


async def register_compute(client: httpx2.AsyncClient, settings: SeedSettings) -> None:
    """Create the local Compute when absent."""

    # Reuse the registered local Compute.
    compute = await development_compute(client)
    if compute is not None:
        return

    # Register the fixed local infrastructure through the same API contract as an administrator.
    response = await client.post(
        "/api/v1/computes",
        json={
            "name": DEVELOPMENT_COMPUTE,
            "kubeconfig": settings.KUBECONFIG.read_text(encoding="utf-8"),
            "gateway_url": "https://127.0.0.1:8443",
            # Controller endpoint reachable from the host; administrator keys are read from the cluster.
            "storage_endpoint": "https://storage.localhost:9443",
        },
    )
    if response.status_code != 409:
        response.raise_for_status()
        return

    # Accept a concurrent registration only when the local Compute now exists.
    compute = await development_compute(client)
    if compute is None:
        raise RuntimeError("Local Compute registration was not recorded")


async def development_organization(client: httpx2.AsyncClient) -> OrganizationIdentity | None:
    """Return the local development Organization when present."""

    response = await client.get("/api/v1/me/organizations")
    response.raise_for_status()
    organizations = [UserOrganizationMembership.model_validate(membership).organization for membership in response.json()]
    matches = [organization for organization in organizations if organization.name == DEVELOPMENT_ORGANIZATION]
    if len(matches) > 1:
        raise RuntimeError("Multiple development Organizations match ACME Ink; select one before seeding")
    return next(iter(matches), None)


async def create_organization(client: httpx2.AsyncClient) -> OrganizationIdentity:
    """Create the local development Organization when absent."""

    organization = await development_organization(client)
    if organization is not None:
        return organization

    # Create the development Organization with Platform-owned infrastructure defaults.
    response = await client.post("/api/v1/organizations", json={"name": DEVELOPMENT_ORGANIZATION})
    response.raise_for_status()
    return OrganizationIdentity.model_validate(response.json())


async def create_sample(
    client: httpx2.AsyncClient,
    settings: SeedSettings,
    organization: OrganizationIdentity,
    *,
    reset_sample: bool,
) -> None:
    """Create the sample and preserve existing data unless a reset was requested."""

    # Find only the seeded sample; leave other Organization Solutions untouched.
    response = await client.get(f"/api/v1/organizations/{organization.id}/solutions")
    response.raise_for_status()
    solutions = [OrganizationSolutionSummary.model_validate(payload) for payload in response.json()]
    previous_ids = {solution.id for solution in solutions}
    matches = [solution for solution in solutions if solution.name == SAMPLE_SOLUTION]
    if len(matches) > 1:
        raise RuntimeError(f"Multiple development Solutions match {SAMPLE_SOLUTION}; select one before seeding")
    solution = next(iter(matches), None)
    if solution is not None:
        if not reset_sample:
            logging.getLogger(__name__).warning("Keeping the deployed sample. To delete its data and replace it: make seed RESET_SAMPLE=1")
            return

        # Request normal lifecycle cleanup so the old schema, credentials, and attachments are removed together.
        print("Removing the local sample Solution, including its database and attachments.")
        response = await client.delete(f"/api/v1/solutions/{solution.id}")
        response.raise_for_status()

        # Wait for resource cleanup, not merely for the tombstone to be recorded.
        async with asyncio.timeout(300):
            while True:
                response = await client.get("/api/v1/operations", params={"search": "solution.delete", "page_size": 100})
                response.raise_for_status()
                operations = Page[OperationResponse].model_validate(response.json()).items

                # Wait for the actual deletion operation before recreating the sample.
                operation = next((operation for operation in operations if operation.target_id == solution.id), None)
                if operation is not None:
                    # Failed cleanup must not be mistaken for permission to recreate the sample.
                    if operation.status == "failed":
                        raise RuntimeError(f"Sample cleanup failed: {operation.failed}")

                    # Recreate the sample only after cleanup is terminally acknowledged.
                    if operation.status == "completed":
                        break
                await asyncio.sleep(1)

    # Create a new Solution identity so its initial migration runs against a fresh schema.
    print("Creating the local sample Solution from the current image.")
    response = await client.post(
        f"/api/v1/organizations/{organization.id}/solutions",
        json={
            "name": SAMPLE_SOLUTION,
            "image": "localhost:15000/sample:latest",
            "envs": settings.SAMPLE_ENVS,
            "description": "Track building projects and construction phases for ACME Ink.",
        },
    )

    # A missing local image requires the separate image-build workflow.
    if response.status_code == 404:
        raise RuntimeError("Sample image 'localhost:15000/sample:latest' was not found in the local registry; run 'make image' first")
    response.raise_for_status()

    # Resolve the new UUID because Solution creation returns no response body.
    response = await client.get(f"/api/v1/organizations/{organization.id}/solutions")
    response.raise_for_status()
    matches = [
        solution
        for solution in (OrganizationSolutionSummary.model_validate(payload) for payload in response.json())
        if solution.name == SAMPLE_SOLUTION and solution.id not in previous_ids
    ]
    if len(matches) != 1:
        raise RuntimeError("Could not identify the newly created development Solution")
    created = matches[0]

    # Publish the illustrative sample through the same maintainer boundary as the application.
    response = await client.patch(f"/api/v1/solutions/{created.id}/visibility", json={"public": True})
    response.raise_for_status()

    # Do not report seed success while the new schema or View runtime is still being provisioned.
    async with asyncio.timeout(300):
        while True:
            response = await client.get(f"/api/v1/organizations/{organization.id}/solutions")
            response.raise_for_status()
            solution = next(
                (
                    solution
                    # Validate response entries before selecting the recreated sample.
                    for solution in (OrganizationSolutionSummary.model_validate(payload) for payload in response.json())
                    if solution.id == created.id
                ),
                None,
            )
            if solution is not None:
                # Surface a failed sample deployment instead of polling forever.
                if solution.status == "failed":
                    raise RuntimeError("Sample deployment failed. Review its logs in the Platform.")

                # Return only after the sample deployment becomes available.
                if solution.status == "running":
                    break
            await asyncio.sleep(1)

    print(f"Sample ready: {env.PUBLIC_URL}/{organization.id}/{created.id}")


async def create_invited_organization() -> None:
    """Restore a pending invitation for the administrator in a separately owned Organization."""

    # Bootstrap a separate owner without requiring email verification or known login credentials.
    async with session.session_scope() as database:
        owner = await users.by_email(database, "seed-owner@example.com")
        if owner is None:
            owner = await users.register(database, "Development Owner", "seed-owner@example.com", secrets.token_urlsafe(48))

        # Reuse only the dedicated invitation fixture Organization.
        organization_result = await database.scalars(
            select(Organization).where(
                col(Organization.created_id) == owner.id,
                col(Organization.name) == INVITED_ORGANIZATION,
                col(Organization.deleted_at).is_(None),
            )
        )
        organization = organization_result.one_or_none()
        if organization is None:
            organization = await organizations.create(database, INVITED_ORGANIZATION, owner)

        # Reset accepted invitations so every seed run demonstrates the pending state again.
        administrator = await users.by_email(database, env.ADMIN_EMAIL)
        if administrator is None:
            raise RuntimeError("Development administrator was not found")
        membership = await database.get(UserOrganization, (administrator.id, organization.id))
        if membership is not None:
            await organizations.remove_member(database, organization.id, administrator.id, owner.id)

        # Use the invitation service without delivering development-only email.
        invitation = OrganizationInvitationCreate(email=administrator.email, role=OrganizationRoles.maintain)
        await invitations.create(database, organization.id, invitation, owner.id)
        await database.commit()

    print(f"Pending invitation to ACME Studio ready: {env.PUBLIC_URL}/orgs")


async def create_companies() -> None:
    """Add fictional directory profiles without replacing existing companies."""
    companies = [
        Company(
            uid="CHE000000001",
            name="Alpine Construction AG",
            slug="seed-alpine-construction",
            source="development-seed",
            canton="ZH",
            sector="Construction",
            address="Sample Street 12, 8001 Zürich",
            website="https://alpine-construction.example",
            email="hello@alpine-construction.example",
            legal_form=LegalForm.CORPORATION,
            description="Fictional construction company for development, managing residential and commercial building projects.",
            locations=[{"kind": "Headquarters", "address": "Sample Street 12, 8001 Zürich"}],
        ),
        Company(
            uid="CHE000000002",
            name="Léman Digital Sàrl",
            slug="seed-leman-digital",
            source="development-seed",
            canton="GE",
            sector="Information technology",
            address="Sample Avenue 8, 1201 Genève",
            website="https://leman-digital.example",
            email="hello@leman-digital.example",
            legal_form=LegalForm.LIMITED_LIABILITY_COMPANY,
            description="Fictional software studio for development, building business applications and data integrations.",
            locations=[
                {"kind": "Headquarters", "address": "Sample Avenue 8, 1201 Genève"},
                {"kind": "Office", "address": "Sample Lane 4, 1003 Lausanne"},
            ],
        ),
        Company(
            uid="CHE000000003",
            name="Ticino Design Sagl",
            slug="seed-ticino-design",
            source="development-seed",
            canton="TI",
            sector="Architecture and design",
            address="Sample Piazza 3, 6900 Lugano",
            website="https://ticino-design.example",
            legal_form=LegalForm.LIMITED_LIABILITY_COMPANY,
            description="Fictional design practice for development, specializing in architecture and interior planning.",
        ),
        Company(
            uid="CHE000000004",
            name="Bern Solar Cooperative",
            slug="seed-bern-solar",
            source="development-seed",
            canton="BE",
            sector="Renewable energy",
            address="Sample Way 6, 3011 Bern",
            legal_form=LegalForm.COOPERATIVE,
            description="Fictional energy cooperative for development, supporting community solar installations.",
        ),
    ]
    async with session.session_scope() as database:
        for company in companies:
            existing = await database.scalar(select(col(CompanyDB.id)).where(col(CompanyDB.slug) == company.slug))
            if existing is None:
                database.add(CompanyDB.model_validate(company))
        await database.commit()

    print(f"Sample companies ready: {env.PUBLIC_URL}/explore/companies/")


async def register_card(organization_id: UUID) -> None:
    """Register a reusable Stripe test Visa for the development Organization."""

    # Leave unconfigured development environments on unbilled starter allocations.
    if not env.stripe_enabled:
        print("Skipping test card: Stripe is not configured.")
        return

    # Preserve an existing card instead of creating another on every seed run.
    async with stripe.client() as connection, session.session_scope() as database:
        organization = await organizations.lock(database, organization_id)
        if organization.stripe_payment_method_id is not None:
            print("Development Organization already has a registered card.")
            return

        # Persist the customer before setup so interrupted runs reuse the same Stripe identity.
        if organization.stripe_customer_id is None:
            customer = await connection.v1.customers.create_async(
                {"name": organization.name, "metadata": {"organization_id": str(organization.id)}},
                options={"idempotency_key": f"customer:{organization.id}"},
            )
            organization.stripe_customer_id = customer.id
            await database.commit()
            organization = await organizations.lock(database, organization_id)

            # A competing setup attempt may already have registered the card.
            if organization.stripe_payment_method_id is not None:
                return

        # Reacquiring the lock must still resolve the same persisted Stripe customer.
        if organization.stripe_customer_id is None:
            raise RuntimeError("Development Organization Stripe customer is unavailable")

        # Stripe's test fixture completes setup without card details, Checkout, or a charge.
        intent = await connection.v1.setup_intents.create_async(
            {
                "customer": organization.stripe_customer_id,
                "confirm": True,
                "usage": "off_session",
                "payment_method": "pm_card_visa",
                "allowed_payment_method_types": ["card"],
                "metadata": {"organization_id": str(organization.id)},
            },
            # Repeated seeds reuse the same provider setup attempt.
            options={"idempotency_key": f"seed-card:v3:{organization.id}"},
        )
        await payments.save_setup_intent(organization, intent, connection)
        await database.commit()

    print("Stripe test Visa ending in 4242 registered for ACME Ink.")


async def create_invoice(organization_id: UUID) -> None:
    """Issue a reusable test invoice from the development Organization's allocations."""

    # Invoice fixtures require the same test-mode Stripe configuration as the saved card.
    if not env.stripe_enabled:
        print("Skipping example invoice: Stripe is not configured.")
        return

    # Retain one invoice across seed runs and let normal issuance recover interrupted Stripe requests.
    async with session.session_scope() as database:
        organization = await organizations.lock(database, organization_id)
        invoice = await database.scalar(
            select(Invoice).where(col(Invoice.organization_id) == organization_id).order_by(col(Invoice.period_end)).limit(1)
        )
        if invoice is None:
            # Example invoicing requires completed development payment setup.
            if organization.stripe_customer_id is None or organization.stripe_payment_method_id is None:
                raise RuntimeError("Register the development test card before creating an example invoice")
            if organization.provisioned_at is None:
                raise RuntimeError("Wait for the development Organization's allocations to reconcile before creating an example invoice")
            invoice = Invoice(
                organization_id=organization_id,
                customer_id=organization.stripe_customer_id,
                period_end=datetime.now(UTC).replace(day=1, hour=0, minute=0, second=0, microsecond=0),
                ram_bytes=organization.compute_ram_bytes + organization.database_ram_bytes,
                storage_bytes=organization.storage_bytes + organization.database_storage_bytes,
                cpu_millicores=organization.compute_cpu_millicores + organization.database_cpu_millicores,
            )
            database.add(invoice)
            await database.commit()

        # Use the published allocation rates and Stripe-hosted documents.
        await invoices.issue(database, invoice.id)
        await database.commit()

    print("Example Stripe test invoice ready for ACME Ink.")


async def seed(settings: SeedSettings, *, reset_sample: bool) -> None:
    """Seed local infrastructure and the sample Solution."""

    # Never provision development payment fixtures with live Stripe credentials.
    if env.STRIPE_SECRET_KEY is not None and not env.STRIPE_SECRET_KEY.startswith(("sk_test_", "rk_test_")):
        raise RuntimeError("Development seeding requires a Stripe test-mode key; live-mode credentials are refused")

    # Own the API client for the complete provisioning workflow.
    async with httpx2.AsyncClient(base_url=settings.API_URL, headers={"Origin": env.PUBLIC_URL}, timeout=10, trust_env=False) as client:
        # Release the fixture database connection even when API provisioning fails.
        try:
            # Authenticate with the administrator that the API initializes during startup.
            response = await client.post("/api/v1/auth/password/login", json={"email": env.ADMIN_EMAIL, "password": env.ADMIN_PASSWORD})
            response.raise_for_status()

            await register_compute(client, settings)
            await create_invited_organization()
            await create_companies()

            organization = await create_organization(client)
            await register_card(organization.id)

            # Invoice only allocations acknowledged by successful provider reconciliation.
            async with asyncio.timeout(300):
                while True:
                    response = await client.get(f"/api/v1/organizations/{organization.id}")
                    response.raise_for_status()
                    current = UserOrganizationMembership.model_validate(response.json()).organization
                    if current.status == "failed":
                        raise RuntimeError("Development Organization provisioning failed. Review its operations in the Platform.")
                    if current.status == "running":
                        break
                    await asyncio.sleep(1)

            await create_invoice(organization.id)
            await create_sample(client, settings, organization, reset_sample=reset_sample)

        # Release the seed process's database pool after all API workflows finish.
        finally:
            await session.dispose_engine()


def main() -> None:
    """Seed local development from a synchronous entrypoint."""

    parser = argparse.ArgumentParser()
    parser.add_argument("--reset-sample", action="store_true", help="Replace the deployed sample, including its database and attachments.")
    args = parser.parse_args()
    settings = SeedSettings()
    asyncio.run(seed(settings, reset_sample=args.reset_sample))


if __name__ == "__main__":
    main()
