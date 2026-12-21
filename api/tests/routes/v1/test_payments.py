import hmac
import json
import time
import httpx2
import pytest
import stripe
import hashlib
import secrets
import pytest_asyncio
from http import HTTPStatus
from uuid import uuid4
from types import SimpleNamespace
from httpx2 import AsyncClient
from decimal import Decimal
from fastapi import HTTPException
from datetime import UTC, datetime
from factories import add_member, fetch_operations, create_organization, assert_no_new_operations
from src.utils import stripe as stripe_provider
from contextlib import asynccontextmanager
from src.models import pricing
from unittest.mock import AsyncMock, MagicMock
from tests.conftest import reject_provider_construction
from collections.abc import AsyncIterator, AsyncGenerator
from src.environments import env
from src.models.roles import OrganizationRoles
from src.database.session import session_scope
from src.database.services import payments
from sqlalchemy.ext.asyncio import AsyncSession
from src.database.models.users import User
from src.database.models.association import UserOrganization
from src.database.models.organizations import Organization


@pytest.fixture
def configured_stripe(monkeypatch: pytest.MonkeyPatch) -> str:
    """Configure test-mode credentials without contacting Stripe.

    Returns:
        The generated test-mode Stripe credential.

    """
    credential = secrets.token_urlsafe(32)
    monkeypatch.setattr(env, "STRIPE_SECRET_KEY", "sk_test_payments")
    monkeypatch.setattr(env, "STRIPE_WEBHOOK_SECRET", credential)
    return credential


@pytest.fixture
def unavailable_stripe(monkeypatch: pytest.MonkeyPatch) -> None:
    """Reject provider construction for requests that must stop before Stripe I/O."""
    reject_provider_construction(monkeypatch, (stripe_provider, "client"))


@pytest_asyncio.fixture
async def card_organization(users: tuple[User, User, User]) -> Organization:
    """Persist an owned Organization with a real customer and checkout mapping.

    Returns:
        The owned Organization with Stripe customer and checkout identifiers.

    """
    organization = await create_organization(users[1])
    async with session_scope() as session:
        organization = await session.get(Organization, organization.id)
        assert organization is not None
        organization.stripe_customer_id = "cus_acme"
        organization.stripe_checkout_id = "cs_acme"
        await session.commit()

    # Expose the persisted fixture after payment metadata commits.
    return organization


@pytest_asyncio.fixture
async def billing_members(
    users: tuple[User, User, User],
    card_organization: Organization,
) -> None:
    """Give one user administrative membership and another a separate tenant."""
    organization = card_organization
    await add_member(user=users[2], organization=organization, role=OrganizationRoles.admin)
    await create_organization(users[0], name="other-tenant")


@pytest.fixture
def payment_provider(monkeypatch: pytest.MonkeyPatch) -> MagicMock:
    """Expose display-safe card, invoice, and hosted checkout provider responses.

    Returns:
        The controlled provider factory, including its observable connection.

    """
    connection = MagicMock()
    connection.v1.customers.retrieve_async = AsyncMock(
        return_value=stripe.Customer.construct_from({"id": "cus_acme", "invoice_settings": {"default_payment_method": "pm_acme"}}, None),
    )
    connection.v1.payment_methods.list_async = AsyncMock(
        return_value=stripe.ListObject.construct_from(
            {
                "object": "list",
                "has_more": False,
                "data": [
                    {
                        "id": "pm_acme",
                        "object": "payment_method",
                        # Only display-safe card metadata is returned by the provider boundary.
                        "card": {"brand": "visa", "last4": "4242", "exp_year": 2030, "exp_month": 12},
                    },
                ],
            },
            None,
        ),
    )
    connection.v1.invoices.list_async = AsyncMock(
        return_value=stripe.ListObject.construct_from(
            {
                "object": "list",
                "has_more": False,
                "data": [
                    {
                        "id": "in_acme",
                        "object": "invoice",
                        "total": 1200,
                        "number": "ACME-1",
                        "status": "paid",
                        "currency": "usd",
                        "created": 1767225600,
                        # Provider invoices expose their display and download links.
                        "invoice_pdf": "https://stripe.example/invoice.pdf",
                        "hosted_invoice_url": "https://stripe.example/invoice",
                    },
                    {"id": "in_draft", "object": "invoice", "status": "draft"},
                ],
            },
            None,
        ),
    )

    # Owner-only reads may resolve the Organization's outstanding hosted checkout.
    connection.v1.checkout.sessions.retrieve_async = AsyncMock(
        return_value=stripe.checkout.Session.construct_from(
            {"id": "cs_acme", "status": "open", "url": "https://stripe.example/checkout"},
            None,
        ),
    )
    provider = MagicMock()
    provider.return_value.__aenter__.return_value = connection
    monkeypatch.setattr(stripe_provider, "client", provider)
    return provider


@pytest.mark.usefixtures("configured_stripe")
async def test_owner_lists_display_safe_cards(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    card_organization: Organization,
    payment_provider: MagicMock,
) -> None:
    """Return card display metadata and select the customer's default payment method."""
    # Arrange
    previous_operations = await fetch_operations()

    # Act
    response = await clients[1].get(f"/api/v1/organizations/{card_organization.id}/cards")

    # Assert
    assert response.status_code == HTTPStatus.OK
    assert response.json() == [{"id": "pm_acme", "brand": "visa", "last4": "4242", "exp_year": 2030, "exp_month": 12, "is_default": True}]
    payment_provider.assert_called_once_with()
    connection = payment_provider.return_value.__aenter__.return_value
    connection.v1.customers.retrieve_async.assert_awaited_once_with("cus_acme")
    connection.v1.payment_methods.list_async.assert_awaited_once_with({"customer": "cus_acme", "type": "card", "limit": 100})
    await assert_card_registration_unchanged(card_organization)
    await assert_no_new_operations(previous_operations)


@pytest.mark.usefixtures("configured_stripe")
async def test_owner_lists_issued_provider_invoices(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    card_organization: Organization,
    payment_provider: MagicMock,
) -> None:
    """Omit drafts while exposing issued invoice display and download metadata."""
    # Arrange
    previous_operations = await fetch_operations()

    # Act
    response = await clients[1].get(f"/api/v1/organizations/{card_organization.id}/invoices")

    # Assert
    assert response.status_code == HTTPStatus.OK
    assert response.json() == [
        {
            "id": "in_acme",
            "total": 1200,
            "number": "ACME-1",
            "status": "paid",
            "currency": "usd",
            "created_at": "2026-01-01T00:00:00Z",
            "has_pdf": True,
            "hosted_invoice_url": "https://stripe.example/invoice",
        },
    ]
    payment_provider.assert_called_once_with()
    connection = payment_provider.return_value.__aenter__.return_value
    connection.v1.invoices.list_async.assert_awaited_once_with({"customer": "cus_acme", "limit": 100})
    await assert_card_registration_unchanged(card_organization)
    await assert_no_new_operations(previous_operations)


@pytest.mark.usefixtures("configured_stripe")
async def test_owner_resumes_hosted_checkout(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    card_organization: Organization,
    payment_provider: MagicMock,
) -> None:
    """Reuse the Organization's outstanding provider checkout."""
    # Arrange
    previous_operations = await fetch_operations()

    # Act
    response = await clients[1].post(f"/api/v1/organizations/{card_organization.id}/cards/checkout")

    # Assert
    assert response.status_code == HTTPStatus.OK
    assert response.json() == {"url": "https://stripe.example/checkout"}
    payment_provider.assert_called_once_with()
    connection = payment_provider.return_value.__aenter__.return_value
    connection.v1.checkout.sessions.retrieve_async.assert_awaited_once_with("cs_acme")
    await assert_card_registration_unchanged(card_organization)
    await assert_no_new_operations(previous_operations)


@pytest.mark.parametrize(("method", "endpoint"), [("GET", "cards"), ("GET", "invoices"), ("POST", "cards/checkout")])
@pytest.mark.usefixtures("configured_stripe", "billing_members")
async def test_payment_endpoints_require_the_organizations_owner_before_stripe(
    method: str,
    endpoint: str,
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    card_organization: Organization,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Deny members and cross-tenant administrators before provider access."""
    # Arrange
    organization = card_organization
    url = f"/api/v1/organizations/{organization.id}/{endpoint}"
    previous_operations = await fetch_operations()
    reject_provider_construction(monkeypatch, (stripe_provider, "client"))

    # Act
    member_response = await clients[2].request(method, url)
    outsider_response = await clients[0].request(method, url)

    # Assert
    assert member_response.status_code == HTTPStatus.FORBIDDEN
    assert member_response.json() == {"detail": "Permission required"}
    assert outsider_response.status_code == HTTPStatus.FORBIDDEN
    assert outsider_response.json() == {"detail": "Access required"}
    async with session_scope() as session:
        persisted = await session.get(Organization, organization.id)
        assert persisted is not None
        assert persisted.stripe_customer_id == "cus_acme"
        assert persisted.stripe_checkout_id == "cs_acme"

        # A hosted checkout is not yet a completed payment-method registration.
        assert persisted.stripe_checkout_key is None
        assert persisted.stripe_payment_method_id is None
    await assert_no_new_operations(previous_operations)


@pytest.fixture
def invoice_document(
    monkeypatch: pytest.MonkeyPatch,
    status: str,
    customer: str,
    pdf_url: str,
) -> None:
    """Expose the provider invoice selected for a document download."""
    connection = MagicMock()
    connection.v1.invoices.retrieve_async = AsyncMock(
        return_value=stripe.Invoice.construct_from(
            {"id": "in_acme", "object": "invoice", "status": status, "customer": customer, "invoice_pdf": pdf_url},
            None,
        ),
    )
    provider = MagicMock()
    provider.return_value.__aenter__.return_value = connection
    monkeypatch.setattr(stripe_provider, "client", provider)


@pytest_asyncio.fixture
async def pdf_download(monkeypatch: pytest.MonkeyPatch, download_status: int) -> AsyncGenerator[list[httpx2.Request]]:
    """Capture PDF-origin requests and close the controlled HTTP adapter.

    Yields:
        The external PDF requests observed during the download.

    """
    document = b"%PDF-1.7\ninvoice document"
    requests: list[httpx2.Request] = []

    def fetch_pdf(request: httpx2.Request) -> httpx2.Response:
        """Record external access and return a provider PDF.

        Returns:
            The configured PDF response or redirect used to test provider-origin restrictions.

        """
        requests.append(request)
        if request.url.host != "invoice.stripe.com":
            return httpx2.Response(200, content=document)
        if download_status == HTTPStatus.FOUND:
            return httpx2.Response(302, headers={"Location": "http://127.0.0.1/private"})
        return httpx2.Response(200, content=document)

    transport = httpx2.MockTransport(fetch_pdf)
    http_client = AsyncClient(transport=transport)
    monkeypatch.setattr(httpx2, "AsyncClient", MagicMock(return_value=http_client))
    try:
        yield requests
    finally:
        await http_client.aclose()


@pytest.mark.usefixtures("configured_stripe", "invoice_document")
@pytest.mark.parametrize(
    ("status", "customer", "pdf_url", "download_status", "expected_status", "expected_requests"),
    [
        pytest.param(
            "paid",
            "cus_acme",
            "https://invoice.stripe.com/acme.pdf",
            200,
            200,
            ["https://invoice.stripe.com/acme.pdf"],
            id="issued-customer-invoice",
        ),
        pytest.param("draft", "cus_acme", "https://invoice.stripe.com/acme.pdf", 200, 404, [], id="draft"),
        pytest.param("paid", "cus_other", "https://invoice.stripe.com/acme.pdf", 200, 404, [], id="other-customer"),
        pytest.param("paid", "cus_acme", "https://example.com/acme.pdf", 200, 502, [], id="untrusted-pdf-host"),
        pytest.param(
            "paid",
            "cus_acme",
            "https://invoice.stripe.com/acme.pdf",
            302,
            502,
            ["https://invoice.stripe.com/acme.pdf"],
            id="redirect",
        ),
    ],
)
async def test_invoice_pdf_only_downloads_issued_customer_documents(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    card_organization: Organization,
    expected_status: int,
    expected_requests: list[str],
    pdf_download: list[httpx2.Request],
) -> None:
    """Serve issued customer PDFs and reject unsafe downloads before HTTP access."""
    # Act
    response = await clients[1].get(f"/api/v1/organizations/{card_organization.id}/invoices/in_acme/pdf")

    # Assert
    assert response.status_code == expected_status
    if expected_status == HTTPStatus.OK:
        assert response.content == b"%PDF-1.7\ninvoice document"
        assert response.headers["content-type"] == "application/pdf"
        assert response.headers["content-disposition"] == 'inline; filename="invoice.pdf"'
        assert response.headers["cache-control"] == "private, no-store"
    else:
        assert response.json() == {"detail": "Invoice PDF unavailable"}
    assert [str(request.url) for request in pdf_download] == expected_requests


@pytest.mark.usefixtures("configured_stripe")
async def test_invoice_pdf_accepts_exact_ten_mebibyte_stream_and_closes_transport(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    card_organization: Organization,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Serve the full permitted document and release its provider connection."""
    # Arrange
    connection = MagicMock()
    connection.v1.invoices.retrieve_async = AsyncMock(
        return_value=stripe.Invoice.construct_from(
            {"id": "in_acme", "customer": "cus_acme", "status": "paid", "invoice_pdf": "https://invoice.stripe.com/acme.pdf"},
            None,
        ),
    )
    provider = MagicMock()
    provider.return_value.__aenter__.return_value = connection
    monkeypatch.setattr(stripe_provider, "client", provider)
    consumed: list[int] = []
    remaining_chunks = range(9)
    closed = False

    class DocumentStream(httpx2.AsyncByteStream):
        """Supply a PDF exactly at the download size limit."""

        async def __aiter__(self) -> AsyncIterator[bytes]:
            """Yield the document without buffering it at the HTTP boundary.

            Yields:
                Ten one-mebibyte chunks with a PDF signature.

            """
            yield b"%PDF-" + b"x" * (1024**2 - 5)
            for index in remaining_chunks:
                consumed.append(index)
                yield b"x" * 1024**2

        @staticmethod
        async def aclose() -> None:
            """Record cleanup after the complete download."""
            nonlocal closed
            closed = True

    def fetch_pdf(_request: httpx2.Request) -> httpx2.Response:
        """Return an unbuffered provider document.

        Returns:
            A successful response backed by the bounded document stream.

        """
        stream = DocumentStream()
        return httpx2.Response(200, stream=stream)

    transport = httpx2.MockTransport(fetch_pdf)
    http_client = AsyncClient(transport=transport)
    monkeypatch.setattr(httpx2, "AsyncClient", MagicMock(return_value=http_client))

    # Act
    response = await clients[1].get(f"/api/v1/organizations/{card_organization.id}/invoices/in_acme/pdf")

    # Assert
    assert response.status_code == HTTPStatus.OK
    assert len(response.content) == 10 * 1024**2
    assert response.content.startswith(b"%PDF-")
    assert consumed == list(remaining_chunks)
    assert closed
    assert http_client.is_closed


@pytest.mark.usefixtures("configured_stripe")
@pytest.mark.parametrize(
    ("download", "expected_status"),
    [("oversized", 502), ("timeout", 503), ("deadline", 503), ("non_pdf", 502)],
)
async def test_invoice_pdf_rejects_failed_stream_and_closes_transport(
    download: str,
    expected_status: int,
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    card_organization: Organization,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Bound streamed downloads, redact failures, and release the provider connection."""
    # Arrange
    connection = MagicMock()
    connection.v1.invoices.retrieve_async = AsyncMock(
        return_value=stripe.Invoice.construct_from(
            {"id": "in_acme", "customer": "cus_acme", "status": "paid", "invoice_pdf": "https://invoice.stripe.com/acme.pdf"},
            None,
        ),
    )
    provider = MagicMock()
    provider.return_value.__aenter__.return_value = connection
    monkeypatch.setattr(stripe_provider, "client", provider)
    consumed: list[int] = []
    remaining_chunks = range(9)
    closed = False

    class DocumentStream(httpx2.AsyncByteStream):
        """Supply bounded chunks and failures at the HTTP response boundary."""

        async def __aiter__(self) -> AsyncIterator[bytes]:
            """Yield a PDF at the limit before optional overflow or failure.

            Yields:
                The configured PDF or invalid body chunks up to and optionally beyond the size limit.

            Raises:
                ReadTimeout: If the scenario interrupts the provider stream with an HTTP timeout.
                TimeoutError: If the scenario exceeds the overall PDF deadline.

            """
            if download == "non_pdf":
                yield b"<html>private provider response</html>"
                return
            yield b"%PDF-" + b"x" * (1024**2 - 5)
            if download == "timeout":
                msg = "private provider response"
                raise httpx2.ReadTimeout(msg)
            if download == "deadline":
                msg = "private provider response"
                raise TimeoutError(msg)
            for index in remaining_chunks:
                consumed.append(index)
                yield b"x" * 1024**2
            yield b"x"
            pytest.fail("Download continued after exceeding the PDF size limit")

        @staticmethod
        async def aclose() -> None:
            """Record cleanup even when reading fails."""
            nonlocal closed
            closed = True

    def fetch_pdf(_request: httpx2.Request) -> httpx2.Response:
        """Return an unbuffered provider document.

        Returns:
            A successful response backed by the controlled asynchronous body stream.

        """
        stream = DocumentStream()
        return httpx2.Response(200, stream=stream)

    transport = httpx2.MockTransport(fetch_pdf)
    http_client = AsyncClient(transport=transport)
    monkeypatch.setattr(httpx2, "AsyncClient", MagicMock(return_value=http_client))

    # Act
    response = await clients[1].get(f"/api/v1/organizations/{card_organization.id}/invoices/in_acme/pdf")

    # Assert
    assert response.status_code == expected_status
    assert closed
    assert http_client.is_closed
    assert "private provider response" not in response.text
    assert response.headers["content-type"] == "application/json"
    assert response.json()["detail"].startswith("Invoice PDF")
    if download == "oversized":
        assert consumed == list(remaining_chunks)


@pytest.mark.usefixtures("configured_stripe")
@pytest.mark.parametrize(
    ("customer_exists", "competing_checkout"),
    [
        pytest.param(False, False, id="revoked-after-customer-commit"),
        pytest.param(True, False, id="revoked-after-attempt-commit"),
        pytest.param(True, True, id="checkout-published-after-attempt-commit"),
    ],
)
async def test_checkout_rechecks_owner_and_checkout_after_releasing_locks(
    *,
    customer_exists: bool,
    competing_checkout: bool,
    users: tuple[User, User, User],
    card_organization: Organization,
) -> None:
    """Observe another transaction's revocation or checkout before creating a hosted session."""
    # Arrange
    async with session_scope() as session:
        organization = await session.get(Organization, card_organization.id)
        assert organization is not None
        organization.stripe_checkout_id = None
        organization.stripe_customer_id = "cus_acme" if customer_exists else None
        await session.commit()
        bind = session.bind
    published_key = uuid4()
    interrupted = False

    class CheckoutSession(AsyncSession):
        """Schedule an independent writer at the released transaction boundary."""

        async def commit(self) -> None:
            """Commit normally before letting another transaction change admission state."""
            nonlocal interrupted
            await super().commit()
            if interrupted:
                return
            interrupted = True
            async with session_scope() as writer:
                if competing_checkout:
                    organization = await writer.get(Organization, card_organization.id)
                    assert organization is not None
                    organization.stripe_checkout_id = "cs_competing"
                    organization.stripe_checkout_key = published_key
                else:
                    membership = await writer.get(UserOrganization, (users[1].id, card_organization.id))
                    assert membership is not None
                    membership.role = OrganizationRoles.admin
                await writer.commit()

    connection = MagicMock()
    connection.v1.customers.create_async = AsyncMock(return_value=stripe.Customer.construct_from({"id": "cus_acme"}, None))
    connection.v1.checkout.sessions.retrieve_async = AsyncMock(
        return_value=stripe.checkout.Session.construct_from(
            {"id": "cs_competing", "status": "open", "url": "https://checkout.stripe.com/competing"},
            None,
        ),
    )
    connection.v1.checkout.sessions.create_async = AsyncMock(
        return_value=stripe.checkout.Session.construct_from(
            {"id": "cs_unwanted", "status": "open", "url": "https://checkout.stripe.com/unwanted"},
            None,
        ),
    )

    # Act
    async with CheckoutSession(bind=bind, expire_on_commit=False) as checkout_session:
        if competing_checkout:
            url = await payments.checkout(checkout_session, card_organization.id, users[1].id, connection)
            assert url == "https://checkout.stripe.com/competing"
        else:
            with pytest.raises(HTTPException) as error:
                await payments.checkout(checkout_session, card_organization.id, users[1].id, connection)
            assert error.value.status_code == HTTPStatus.FORBIDDEN

    # Assert
    assert interrupted
    connection.v1.checkout.sessions.create_async.assert_not_awaited()
    async with session_scope() as session:
        organization = await session.get(Organization, card_organization.id)
        assert organization is not None
        assert organization.stripe_customer_id == "cus_acme"
        assert organization.stripe_payment_method_id is None
        assert organization.invoice_due_at is None
        if competing_checkout:
            assert organization.stripe_checkout_id == "cs_competing"
            assert organization.stripe_checkout_key == published_key
        else:
            assert organization.stripe_checkout_id is None
            membership = await session.get(UserOrganization, (users[1].id, card_organization.id))
            assert membership is not None
            assert membership.role == OrganizationRoles.admin


def signed_webhook(secret: str, *, livemode: bool = False) -> tuple[bytes, str]:
    """Sign an otherwise actionable checkout event with a current Stripe timestamp.

    Returns:
        The encoded webhook body and matching timestamped Stripe signature header.

    """
    body = json.dumps(
        {
            "id": "evt_acme",
            "object": "event",
            "type": "checkout.session.completed",
            "livemode": livemode,
            "data": {"object": {"id": "cs_acme", "object": "checkout.session", "customer": "cus_acme"}},
        },
        # Stripe signs the exact encoded JSON body.
    ).encode()

    # Sign the exact webhook bytes using Stripe's timestamped signature format.
    timestamp = int(time.time())
    signature = hmac.new(secret.encode(), str(timestamp).encode() + b"." + body, hashlib.sha256).hexdigest()
    return body, f"t={timestamp},v1={signature}"


async def assert_card_registration_unchanged(organization: Organization) -> None:
    """Check rejected webhooks leave payment authorization and capacity unchanged."""
    async with session_scope() as session:
        persisted = await session.get(Organization, organization.id)
        assert persisted is not None
        assert persisted.stripe_customer_id == organization.stripe_customer_id
        assert persisted.stripe_checkout_id == organization.stripe_checkout_id
        assert persisted.stripe_checkout_key == organization.stripe_checkout_key
        assert persisted.stripe_payment_method_id is None
        assert persisted.invoice_due_at is None

        # Ignored events must not expand infrastructure quotas.
        assert persisted.database_storage_bytes == organization.database_storage_bytes
        assert persisted.storage_bytes == organization.storage_bytes


@pytest.mark.usefixtures("configured_stripe")
@pytest.mark.parametrize(
    ("monthly_prices", "expected_rates"),
    [
        pytest.param(None, ("10", "5", "0.01"), id="published-rates"),
        pytest.param((Decimal(1234), Decimal(567), Decimal("2.5")), ("12.34", "5.67", "0.025"), id="changed-rates"),
    ],
)
async def test_new_checkout_obtains_allocation_billing_consent(
    clients: tuple[AsyncClient, AsyncClient, AsyncClient],
    card_organization: Organization,
    monkeypatch: pytest.MonkeyPatch,
    monthly_prices: tuple[Decimal, Decimal, Decimal] | None,
    expected_rates: tuple[str, str, str],
) -> None:
    """New checkout authorizes allocation billing rather than the obsolete excess-usage terms."""
    # Arrange
    if monthly_prices is not None:
        monkeypatch.setattr(pricing, "CPU_MONTHLY_PRICE", monthly_prices[0])
        monkeypatch.setattr(pricing, "RAM_GIB_MONTHLY_PRICE", monthly_prices[1])
        monkeypatch.setattr(pricing, "STORAGE_GIB_MONTHLY_PRICE", monthly_prices[2])
    async with session_scope() as session:
        organization = await session.get(Organization, card_organization.id)
        assert organization is not None
        organization.stripe_checkout_id = None
        await session.commit()
    connection = MagicMock()
    connection.v1.checkout.sessions.create_async = AsyncMock(
        return_value=stripe.checkout.Session.construct_from(
            {"id": "cs_allocations", "status": "open", "url": "https://stripe.example/allocations"},
            None,
        ),
    )
    provider = MagicMock()
    provider.return_value.__aenter__.return_value = connection
    monkeypatch.setattr(stripe_provider, "client", provider)

    # Act
    response = await clients[1].post(f"/api/v1/organizations/{card_organization.id}/cards/checkout")

    # Assert
    assert response.status_code == HTTPStatus.OK
    assert response.json() == {"url": "https://stripe.example/allocations"}
    assert connection.v1.checkout.sessions.create_async.await_args is not None
    parameters = connection.v1.checkout.sessions.create_async.await_args.args[0]
    consent = parameters["custom_text"]["submit"]["message"]
    assert consent == (
        "By saving your card, you authorize LongLink to charge it monthly for your organization's "
        f"month-end application and database CPU at CHF {expected_rates[0]}/vCPU, RAM at CHF {expected_rates[1]}/GiB, "
        f"and file storage plus database disk at CHF {expected_rates[2]}/GiB. "
        "No payment is taken now."
    )
    async with session_scope() as session:
        organization = await session.get(Organization, card_organization.id)
        assert organization is not None
        assert organization.stripe_checkout_id == "cs_allocations"
        assert organization.stripe_payment_method_id is None
        assert organization.invoice_due_at is None


async def test_delayed_pre_cutover_checkout_cannot_restore_payment_authorization(
    client: AsyncClient,
    card_organization: Organization,
    monkeypatch: pytest.MonkeyPatch,
    configured_stripe: str,
) -> None:
    """Cleared legacy checkout ownership cannot authorize new allocation charges."""
    # Arrange
    async with session_scope() as session:
        organization = await session.get(Organization, card_organization.id)
        assert organization is not None
        organization.stripe_checkout_id = None
        organization.stripe_checkout_key = None
        await session.commit()
    reject_provider_construction(monkeypatch, (stripe_provider, "client"))
    body, signature = signed_webhook(configured_stripe)

    # Act
    response = await client.post("/api/v1/stripe/webhook", content=body, headers={"stripe-signature": signature})

    # Assert
    assert response.status_code == HTTPStatus.NO_CONTENT
    async with session_scope() as session:
        organization = await session.get(Organization, card_organization.id)
        assert organization is not None
        assert organization.stripe_checkout_id is None
        assert organization.stripe_payment_method_id is None
        assert organization.invoice_due_at is None


@pytest.fixture
def card_registration_clock(monkeypatch: pytest.MonkeyPatch) -> MagicMock:
    """Control billing boundaries across registration and replay.

    Returns:
        The clock used by card registration.

    """
    clock = MagicMock(wraps=datetime)
    clock.now.return_value = datetime(2026, 11, 10, tzinfo=UTC)
    monkeypatch.setattr(payments, "datetime", clock)
    return clock


@pytest.fixture
def setup_intent() -> stripe.SetupIntent:
    """Provide a completed card setup for the owned customer.

    Returns:
        The provider's successful setup intent.

    """
    return stripe.SetupIntent.construct_from(
        {"id": "seti_acme", "customer": "cus_acme", "status": "succeeded", "payment_method": "pm_acme"},
        None,
    )


@pytest.fixture
def card_setup_provider(monkeypatch: pytest.MonkeyPatch, setup_intent: stripe.SetupIntent) -> SimpleNamespace:
    """Expose controlled Stripe card-registration operations.

    Returns:
        The external Stripe adapter whose side effects remain observable.

    """
    retrieve_checkout = AsyncMock(
        return_value=stripe.checkout.Session.construct_from(
            {"id": "cs_acme", "customer": "cus_acme", "mode": "setup", "status": "complete", "setup_intent": "seti_acme"},
            None,
        ),
    )
    retrieve_intent = AsyncMock(return_value=setup_intent)
    update_customer = AsyncMock(return_value=None)
    connection = SimpleNamespace(
        v1=SimpleNamespace(
            checkout=SimpleNamespace(sessions=SimpleNamespace(retrieve_async=retrieve_checkout)),
            setup_intents=SimpleNamespace(retrieve_async=retrieve_intent),
            customers=SimpleNamespace(update_async=update_customer),
        ),
    )

    @asynccontextmanager
    async def stripe_client() -> AsyncGenerator[SimpleNamespace]:
        """Expose only the Stripe operations consumed by card registration.

        Yields:
            The controlled Stripe adapter implementing card-registration operations.

        """
        yield connection

    monkeypatch.setattr(stripe_provider, "client", stripe_client)
    return connection


@pytest.fixture
def signed_card_event(configured_stripe: str) -> tuple[bytes, str]:
    """Sign a checkout completion with the configured webhook secret.

    Returns:
        The serialized event and its authentic Stripe signature.

    """
    return signed_webhook(configured_stripe)


@pytest.mark.parametrize(
    "setup_intent",
    [
        stripe.SetupIntent.construct_from(
            {"id": "seti_acme", "customer": customer, "status": status, "payment_method": method},
            None,
        )
        for customer, status, method in (
            ("cus_foreign", "succeeded", "pm_acme"),
            ("cus_acme", "requires_action", "pm_acme"),
            ("cus_acme", "succeeded", None),
        )
    ],
)
async def test_signed_webhook_rejects_incomplete_or_foreign_card_setup(
    client: AsyncClient,
    card_organization: Organization,
    card_setup_provider: SimpleNamespace,
    signed_card_event: tuple[bytes, str],
) -> None:
    """Reject unowned or incomplete setup without changing billing or queuing work."""
    # Arrange
    body, signature = signed_card_event
    previous_operations = await fetch_operations()

    # Act
    response = await client.post("/api/v1/stripe/webhook", content=body, headers={"stripe-signature": signature})

    # Assert
    assert response.status_code == HTTPStatus.CONFLICT
    assert response.json() == {"detail": "Card registration is not complete"}
    card_setup_provider.v1.customers.update_async.assert_not_awaited()
    await assert_card_registration_unchanged(card_organization)
    await assert_no_new_operations(previous_operations)


async def test_signed_webhook_validates_card_setup_and_preserves_billing_on_replay(
    client: AsyncClient,
    card_organization: Organization,
    card_setup_provider: SimpleNamespace,
    signed_card_event: tuple[bytes, str],
    card_registration_clock: MagicMock,
) -> None:
    """Register authorization once without changing allocations or infrastructure work."""
    # Arrange
    body, signature = signed_card_event

    # Act
    response = await client.post("/api/v1/stripe/webhook", content=body, headers={"stripe-signature": signature})

    # Assert
    assert response.status_code == HTTPStatus.NO_CONTENT
    assert response.content == b""
    async with session_scope() as session:
        persisted = await session.get(Organization, card_organization.id)
        assert persisted is not None
        assert persisted.stripe_payment_method_id == "pm_acme"
        assert persisted.invoice_due_at == datetime(2026, 12, 1, tzinfo=UTC)
        assert persisted.database_storage_bytes == card_organization.database_storage_bytes
        assert persisted.storage_bytes == card_organization.storage_bytes
        assert persisted.compute_cpu_millicores == card_organization.compute_cpu_millicores
        assert persisted.compute_ram_bytes == card_organization.compute_ram_bytes
    recorded_operations = await fetch_operations()
    assert recorded_operations == []
    card_setup_provider.v1.checkout.sessions.retrieve_async.assert_awaited_once_with("cs_acme")
    card_setup_provider.v1.setup_intents.retrieve_async.assert_awaited_once_with("seti_acme")
    card_setup_provider.v1.customers.update_async.assert_awaited_once_with(
        "cus_acme",
        {"invoice_settings": {"default_payment_method": "pm_acme"}},
        options={"idempotency_key": "card:seti_acme"},
    )

    # Act
    card_registration_clock.now.return_value = datetime(2026, 12, 10, tzinfo=UTC)
    replay = await client.post("/api/v1/stripe/webhook", content=body, headers={"stripe-signature": signature})

    # Assert
    assert replay.status_code == HTTPStatus.NO_CONTENT
    assert replay.content == b""
    async with session_scope() as session:
        persisted = await session.get(Organization, card_organization.id)
        assert persisted is not None
        assert persisted.stripe_payment_method_id == "pm_acme"
        assert persisted.invoice_due_at == datetime(2026, 12, 1, tzinfo=UTC)
        assert persisted.database_storage_bytes == card_organization.database_storage_bytes
        assert persisted.storage_bytes == card_organization.storage_bytes
    await assert_no_new_operations(recorded_operations)
    card_setup_provider.v1.checkout.sessions.retrieve_async.assert_awaited_with("cs_acme")
    card_setup_provider.v1.setup_intents.retrieve_async.assert_awaited_with("seti_acme")
    card_setup_provider.v1.customers.update_async.assert_awaited_with(
        "cus_acme",
        {"invoice_settings": {"default_payment_method": "pm_acme"}},
        options={"idempotency_key": "card:seti_acme"},
    )


@pytest.mark.usefixtures("unavailable_stripe")
async def test_webhook_rejects_invalid_signature_without_registering_card(
    client: AsyncClient,
    card_organization: Organization,
    configured_stripe: str,
) -> None:
    """Reject a correctly formed checkout event signed with the wrong secret."""
    # Arrange
    body, signature = signed_webhook(f"{configured_stripe}-invalid")
    previous_operations = await fetch_operations()

    # Act
    response = await client.post("/api/v1/stripe/webhook", content=body, headers={"stripe-signature": signature})

    # Assert
    assert response.status_code == HTTPStatus.BAD_REQUEST
    assert response.json() == {"detail": "Invalid Stripe signature"}
    await assert_card_registration_unchanged(card_organization)
    await assert_no_new_operations(previous_operations)


@pytest.mark.usefixtures("unavailable_stripe")
async def test_webhook_rejects_signed_event_from_the_wrong_stripe_mode(
    client: AsyncClient,
    card_organization: Organization,
    configured_stripe: str,
) -> None:
    """Reject a valid live-mode signature on a test-mode deployment."""
    # Arrange
    body, signature = signed_webhook(configured_stripe, livemode=True)
    previous_operations = await fetch_operations()

    # Act
    response = await client.post("/api/v1/stripe/webhook", content=body, headers={"stripe-signature": signature})

    # Assert
    assert response.status_code == HTTPStatus.BAD_REQUEST
    assert response.json() == {"detail": "Stripe mode mismatch"}
    await assert_card_registration_unchanged(card_organization)
    await assert_no_new_operations(previous_operations)


WEBHOOK_SIZES = [(1024 * 1024, 400, "Invalid Stripe signature"), (1024 * 1024 + 1, 413, "Webhook too large")]


@pytest.mark.parametrize(("size", "status", "detail"), WEBHOOK_SIZES)
@pytest.mark.usefixtures("configured_stripe", "unavailable_stripe")
async def test_webhook_enforces_one_mebibyte_limit_before_signature_verification(
    *,
    size: int,
    status: int,
    detail: str,
    client: AsyncClient,
    card_organization: Organization,
) -> None:
    """Check the exact size boundary reaches verification, while oversized bodies do not."""
    # Arrange
    previous_operations = await fetch_operations()

    # Act
    response = await client.post("/api/v1/stripe/webhook", content=b"x" * size)

    # Assert
    assert response.status_code == status
    assert response.json() == {"detail": detail}
    await assert_card_registration_unchanged(card_organization)
    await assert_no_new_operations(previous_operations)
