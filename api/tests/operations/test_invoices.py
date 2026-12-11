import json
import pytest
import stripe
import asyncio
import contextlib
import pytest_asyncio
from http import HTTPStatus
from uuid import UUID
from types import SimpleNamespace
from decimal import ROUND_HALF_UP, Decimal
from fastapi import HTTPException
from datetime import UTC, datetime
from sqlmodel import col
from factories import create_organization
from sqlalchemy import event, select
from urllib.parse import parse_qs, urlsplit
from src.operations import invoices
from collections.abc import AsyncGenerator
from src.environments import env
from src.models.statuses import Status
from src.database.session import session_scope
from src.database.services import organizations
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession
from src.models.organizations import DatabaseState
from src.database.models.users import User
from src.database.models.invoices import Invoice
from src.database.models.organizations import Organization

pytestmark = pytest.mark.usefixtures("reset_db")

LEGACY_USAGE_PRICING_VERSION = 1
DECIMAL_ALLOCATION_PRICING_VERSION = 2
BINARY_ALLOCATION_PRICING_VERSION = 3


@pytest.mark.parametrize("status", [Status.running, Status.creating, Status.failed])
async def test_snapshot_freezes_total_allocations_once_without_measuring_consumption(
    users: tuple[User, User, User],
    status: Status,
) -> None:
    """Freeze allocations once without requiring available databases, storage, or per-user usage."""
    # Arrange
    organization = await create_organization(users[0])
    period_end = datetime.now(UTC).replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    async with session_scope() as session:
        persisted = await session.get(Organization, organization.id)
        assert persisted is not None
        persisted.status = status
        persisted.stripe_customer_id = "cus_usage"
        persisted.stripe_payment_method_id = "pm_usage"
        persisted.compute_cpu_millicores = 2000
        persisted.compute_ram_bytes = 1_750_000_000
        persisted.storage_bytes = 12_500_000_000
        persisted.database_cpu_millicores = 1000
        persisted.database_ram_bytes = 1024**3
        persisted.database_storage_bytes = 5 * 1024**3
        persisted.provisioned_at = period_end
        persisted.database_state = DatabaseState.failed

        # Make the captured Organization eligible for the closed billing period.
        persisted.invoice_due_at = period_end
        await session.commit()

    # Act
    await invoices.snapshot(organization.id, period_end)
    async with session_scope() as session:
        persisted = await session.get(Organization, organization.id)
        assert persisted is not None
        persisted.compute_cpu_millicores = 3000
        await session.commit()
    await invoices.snapshot(organization.id, period_end)

    # Assert
    async with session_scope() as session:
        result = await session.scalars(select(Invoice))
        invoice = result.one()
        assert invoice.organization_id == organization.id
        assert invoice.customer_id == "cus_usage"
        assert invoice.period_end == period_end
        assert invoice.pricing_version == BINARY_ALLOCATION_PRICING_VERSION
        assert (invoice.cpu_millicores, invoice.ram_bytes, invoice.storage_bytes) == (3000, 2_823_741_824, 17_868_709_120)
        persisted = await session.get(Organization, organization.id)
        assert persisted is not None

        # Capturing usage advances the next billing boundary once.
        assert persisted.invoice_due_at == invoices.dates.next_month(period_end)


@pytest.mark.parametrize("missing", ["card", "allocation"])
async def test_snapshot_skips_cardless_or_unprovisioned_periods(users: tuple[User, User, User], missing: str) -> None:
    """Do not retroactively charge months before consent or successful provisioning."""
    # Arrange
    organization = await create_organization(users[0])
    period_end = datetime(2026, 11, 1, tzinfo=UTC)
    async with session_scope() as session:
        persisted = await session.get(Organization, organization.id)
        assert persisted is not None
        persisted.status = Status.running
        persisted.stripe_customer_id = "cus_unconsented"
        persisted.invoice_due_at = period_end
        if missing == "card":
            persisted.provisioned_at = period_end
        else:
            persisted.stripe_payment_method_id = "pm_new_consent"
        await session.commit()

    # Act
    await invoices.snapshot(organization.id, period_end)
    async with session_scope() as session:
        persisted = await session.get(Organization, organization.id)
        assert persisted is not None
        persisted.stripe_payment_method_id = "pm_new_consent"
        persisted.provisioned_at = period_end
        await session.commit()
    await invoices.snapshot(organization.id, period_end)

    # Assert
    async with session_scope() as session:
        result = await session.scalars(select(Invoice))
        assert result.all() == []
        persisted = await session.get(Organization, organization.id)
        assert persisted is not None
        assert persisted.invoice_due_at == datetime(2026, 12, 1, tzinfo=UTC)


async def test_capture_and_confirmed_allocation_update_share_the_callers_transaction(users: tuple[User, User, User]) -> None:
    """Capture the closed month before publishing new totals, without committing the caller's work."""
    # Arrange
    organization = await create_organization(users[0])
    period_end = datetime(2026, 11, 1, tzinfo=UTC)
    initial_cpu_millicores = 1000
    async with session_scope() as session:
        persisted = await session.get(Organization, organization.id)
        assert persisted is not None
        persisted.stripe_customer_id = "cus_transition"
        persisted.stripe_payment_method_id = "pm_transition"
        persisted.invoice_due_at = period_end
        persisted.provisioned_at = period_end
        persisted.compute_cpu_millicores = initial_cpu_millicores
        persisted.database_cpu_millicores = 1000
        persisted.compute_ram_bytes = 1_000_000_000
        persisted.database_ram_bytes = 1_000_000_000
        persisted.storage_bytes = 5_000_000_000
        persisted.database_storage_bytes = 5_000_000_000
        await session.commit()

    # Act
    async with session_scope() as session:
        persisted = await organizations.lock(session, organization.id)
        invoices.capture(session, persisted, period_end)
        persisted.compute_cpu_millicores = 3000
        persisted.compute_ram_bytes = 3_000_000_000
        persisted.storage_bytes = 15_000_000_000
        result = await session.scalars(select(Invoice))
        captured = result.one()

        # Assert
        assert (captured.cpu_millicores, captured.ram_bytes, captured.storage_bytes) == (2000, 2_000_000_000, 10_000_000_000)
        await session.rollback()

    # Assert
    async with session_scope() as session:
        result = await session.scalars(select(Invoice))
        assert result.all() == []
        persisted = await session.get(Organization, organization.id)
        assert persisted is not None
        assert persisted.invoice_due_at == period_end
        assert persisted.compute_cpu_millicores == initial_cpu_millicores
        assert persisted.provisioned_at == period_end


class StripeIssuance:
    """Retain Stripe HTTP state across issuance attempts without idempotency caching."""

    def __init__(self, invoice: Invoice, crash_after: str) -> None:
        """Configure the remote state and the write whose response is lost."""
        self.invoice = invoice
        self.crash_after = crash_after
        self.remote_invoices: list[dict] = []
        self.remote_items: list[dict] = []
        self.remote_coupons: dict[str, dict] = {}
        self.finalized_totals: list[int] = []
        self.provider_mutations: list[tuple[str, str]] = []

    def read(self, url: str) -> tuple[dict, int]:
        """Serve invoice recovery reads and distinguish missing coupons.

        Returns:
            Provider payload and HTTP status.

        Raises:
            AssertionError: If the application requests an unexpected resource.

        """
        path = urlsplit(url).path
        if path == "/v1/invoices":
            assert parse_qs(urlsplit(url).query)["customer"] == ["cus_retry"]
            return {"object": "list", "data": self.remote_invoices, "has_more": False, "url": path}, 200
        if path == "/v1/invoiceitems":
            assert parse_qs(urlsplit(url).query)["invoice"] == ["in_1"]
            return {"object": "list", "data": self.remote_items, "has_more": False, "url": path}, 200
        if path.startswith("/v1/coupons/"):
            coupon_id = path.rsplit("/", 1)[1]
            if coupon_id not in self.remote_coupons:
                error = {"error": {"type": "invalid_request_error", "code": "resource_missing", "message": "No such coupon", "param": "id"}}
                return error, 404
            return self.remote_coupons[coupon_id], 200
        if path == "/v1/invoices/in_1":
            return self.remote_invoices[0], 200
        msg = f"Unexpected Stripe read: {url}"
        raise AssertionError(msg)

    def write(self, path: str, params: dict[str, list[str]]) -> tuple[dict, str | None]:
        """Apply invoice writes before returning their response and interruption point.

        Returns:
            The mutated provider resource and the completed issuance stage.

        Raises:
            AssertionError: If the application attempts an unexpected provider write.

        """
        if path == "/v1/invoices":
            assert params["customer"] == ["cus_retry"]
            assert params["pending_invoice_items_behavior"] == ["exclude"]
            remote = {
                "id": f"in_{len(self.remote_invoices) + 1}",
                "object": "invoice",
                "customer": params["customer"][0],
                "currency": params["currency"][0],
                "status": "draft",
                "metadata": {"longlink_invoice_id": params["metadata[longlink_invoice_id]"][0]},
                "total": 0,
            }
            self.remote_invoices.append(remote)
            return remote, "invoice"
        if path == "/v1/invoiceitems":
            assert params["invoice"] == ["in_1"]
            item = {
                "id": f"ii_{len(self.remote_items) + 1}",
                "object": "invoiceitem",
                "amount": int(
                    (Decimal(params["unit_amount_decimal"][0]) * int(params["quantity"][0])).quantize(Decimal(1), rounding=ROUND_HALF_UP),
                ),
                "quantity": int(params["quantity"][0]),
                "unit_amount_decimal": params["unit_amount_decimal"][0],
                "description": params["description"][0],
                "metadata": {
                    "longlink_invoice_id": params["metadata[longlink_invoice_id]"][0],
                    "resource": params["metadata[resource]"][0],
                },
            }
            self.remote_items.append(item)
            self.remote_invoices[0]["total"] += item["amount"]
            return item, "item"
        if path == "/v1/coupons":
            coupon_id = params["id"][0]
            assert coupon_id not in self.remote_coupons
            coupon = {
                "id": coupon_id,
                "object": "coupon",
                "name": params["name"][0],
                "amount_off": int(params["amount_off"][0]),
                "currency": params["currency"][0],
                "duration": params["duration"][0],
                "metadata": {"longlink_invoice_id": params["metadata[longlink_invoice_id]"][0]},
            }
            self.remote_coupons[coupon_id] = coupon
            return coupon, "coupon"
        if path == "/v1/invoices/in_1":
            discount = 0
            if self.invoice.pricing_version == 1:
                coupon = self.remote_coupons[params["discounts[0][coupon]"][0]]
                discount = coupon["amount_off"]
            else:
                assert params["discounts"] == [""]
            self.remote_invoices[0]["total"] = sum(item["amount"] for item in self.remote_items) - discount
            return self.remote_invoices[0], None
        if path == "/v1/invoices/in_1/finalize":
            assert params["auto_advance"] == ["true"]
            self.remote_invoices[0]["status"] = "open"
            self.finalized_totals.append(self.remote_invoices[0]["total"])
            return self.remote_invoices[0], "finalize"
        msg = f"Unexpected Stripe write: {path}"
        raise AssertionError(msg)

    async def request(
        self,
        method: str,
        url: str,
        _headers: object,
        post_data: str | None = None,
    ) -> tuple[bytes, int, dict[str, str]]:
        """Decode SDK wire requests and lose selected responses after provider success.

        Returns:
            Encoded Stripe JSON, HTTP status, and response headers.

        Raises:
            RuntimeError: After applying the configured provider write.

        """
        if method == "get":
            payload, status = self.read(url)
            return json.dumps(payload).encode(), status, {}
        assert method == "post"
        path = urlsplit(url).path
        self.provider_mutations.append((method, path))
        payload, stage = self.write(path, parse_qs(post_data or "", keep_blank_values=True))
        if stage == self.crash_after:
            msg = "process interrupted after Stripe success"
            raise RuntimeError(msg)
        return json.dumps(payload).encode(), 200, {}


@pytest_asyncio.fixture
async def issuance(request: pytest.FixtureRequest, monkeypatch: pytest.MonkeyPatch) -> StripeIssuance:
    """Persist pending usage and install only the Stripe HTTP boundary.

    Returns:
        The provider state retained across issuance retries.

    """
    pricing_version, crash_after = request.param
    invoice = Invoice(
        pricing_version=pricing_version,
        customer_id="cus_retry",
        period_end=datetime.now(UTC).replace(day=1, hour=0, minute=0, second=0, microsecond=0),
        users=7,
        cpu_millicores=2500,
        ram_bytes=7 * 1024**3 // 4 if pricing_version == BINARY_ALLOCATION_PRICING_VERSION else 1_750_000_000,
        database_bytes=100 * 1024**2 + 1024**3,
        storage_bytes=(
            2 * 1024**3 + 1
            if pricing_version == LEGACY_USAGE_PRICING_VERSION
            else 25 * 1024**3 // 2
            if pricing_version == BINARY_ALLOCATION_PRICING_VERSION
            else 12_500_000_000
        ),
    )
    async with session_scope() as session:
        # Persist pending usage before exercising remote issuance retries.
        session.add(invoice)
        await session.commit()

    provider = StripeIssuance(invoice, crash_after)
    monkeypatch.setattr(env, "STRIPE_SECRET_KEY", "sk_test_invoices")
    monkeypatch.setattr(env, "STRIPE_WEBHOOK_SECRET", "whsec_invoices")

    monkeypatch.setattr(stripe.HTTPXClient, "request_async", provider.request)
    return provider


@pytest.mark.parametrize(
    "issuance",
    [
        (1, "invoice"),
        (1, "item"),
        (1, "coupon"),
        (1, "finalize"),
        (2, "invoice"),
        (2, "item"),
        (2, "finalize"),
        (3, "invoice"),
        (3, "item"),
        (3, "finalize"),
    ],
    indirect=True,
)
async def test_issue_recovers_remote_success_after_crash_without_duplicate_charges(issuance: StripeIssuance) -> None:
    """Recover remote side effects after local rollback, even without retained idempotency keys."""
    # Arrange
    invoice = issuance.invoice
    pricing_version = invoice.pricing_version
    remote_invoices = issuance.remote_invoices
    remote_items = issuance.remote_items
    remote_coupons = issuance.remote_coupons
    finalized_totals = issuance.finalized_totals

    # Act
    with pytest.raises(RuntimeError, match="process interrupted after Stripe success"):
        async with session_scope() as session:
            await invoices.issue(session, invoice.id)

    # Assert
    async with session_scope() as session:
        persisted = await session.get(Invoice, invoice.id)
        assert persisted is not None
        assert persisted.issued_at is None
        assert persisted.stripe_invoice_id is None
    assert len(remote_invoices) == 1

    # Act
    issuance.crash_after = ""
    async with session_scope() as session:
        await invoices.issue(session, invoice.id)
        await session.commit()
    async with session_scope() as session:
        await invoices.issue(session, invoice.id)
        await session.commit()

    # Assert
    async with session_scope() as session:
        persisted = await session.get(Invoice, invoice.id)
        assert persisted is not None
        assert persisted.stripe_invoice_id == "in_1"
        assert persisted.issued_at is not None
    assert len(remote_invoices) == 1
    assert all(item["metadata"]["longlink_invoice_id"] == str(invoice.id) for item in remote_items)
    if pricing_version in {DECIMAL_ALLOCATION_PRICING_VERSION, BINARY_ALLOCATION_PRICING_VERSION}:
        assert finalized_totals == [3388]
        assert [(item["metadata"]["resource"], item["amount"]) for item in remote_items] == [("cpu", 2500), ("ram", 875), ("storage", 13)]
        assert [item["quantity"] for item in remote_items] == [1, 1, 1]
        assert [item["unit_amount_decimal"] for item in remote_items] == ["2500", "875", "13"]
        if pricing_version == DECIMAL_ALLOCATION_PRICING_VERSION:
            assert [item["description"] for item in remote_items] == [
                "CPU: 2.5 vCPU × CHF 10/vCPU",
                "RAM: 1.75 GB × CHF 5/GB",
                "Storage: 12.5 GB × CHF 0.01/GB",
            ]
        else:
            assert [item["description"] for item in remote_items] == [
                "CPU: 2.5 vCPU × CHF 10/vCPU",
                "RAM: 1.75 GiB × CHF 5/GiB",
                "Storage: 12.5 GiB × CHF 0.01/GiB",
            ]
        assert remote_coupons == {}
        return

    # Historical pending invoices retain their original free credits and integer-MiB rounding.
    assert finalized_totals == [2123]
    assert [(item["metadata"]["resource"], item["amount"]) for item in remote_items] == [
        ("users", 7000),
        ("database", 112),
        ("storage", 41),
    ]
    assert [item["quantity"] for item in remote_items] == [7, 1124, 2049]

    # Verify actual Stripe prices and the recovered free-allowance discount.
    assert [item["unit_amount_decimal"] for item in remote_items] == ["1000", "0.1", "0.02"]
    assert list(remote_coupons.values()) == [
        {
            "id": f"free_{invoice.id.hex}",
            "object": "coupon",
            "name": "Free-tier discount",
            "amount_off": 5030,
            "currency": "chf",
            "duration": "once",
            # The free-allowance coupon remains bound to this invoice.
            "metadata": {"longlink_invoice_id": str(invoice.id)},
        },
    ]


@pytest.mark.parametrize("issuance", [(1, "coupon")], indirect=True)
@pytest.mark.parametrize("coupon_fault", ["amount", "currency", "ownership"])
async def test_issue_rejects_tampered_coupon_after_remote_success(issuance: StripeIssuance, coupon_fault: str) -> None:
    """Reject altered coupons on recovery before any further provider writes."""
    # Arrange
    invoice = issuance.invoice
    with pytest.raises(RuntimeError, match="process interrupted after Stripe success"):
        async with session_scope() as session:
            await invoices.issue(session, invoice.id)
    async with session_scope() as session:
        persisted = await session.get(Invoice, invoice.id)
        assert persisted is not None
        assert persisted.issued_at is None
        assert persisted.stripe_invoice_id is None
    assert len(issuance.remote_invoices) == 1
    issuance.crash_after = ""
    coupon = issuance.remote_coupons[f"free_{invoice.id.hex}"]
    if coupon_fault == "amount":
        coupon["amount_off"] += 1
    elif coupon_fault == "currency":
        coupon["currency"] = "eur"
    else:
        coupon["metadata"]["longlink_invoice_id"] = "00000000-0000-0000-0000-000000000001"
    previous_mutations = issuance.provider_mutations.copy()

    # Act
    with pytest.raises(HTTPException) as error:
        async with session_scope() as session:
            await invoices.issue(session, invoice.id)

    # Assert
    assert error.value.status_code == HTTPStatus.CONFLICT
    assert error.value.detail == "Stripe invoice discount does not match measured usage"
    assert issuance.provider_mutations == previous_mutations
    assert issuance.finalized_totals == []
    async with session_scope() as session:
        persisted = await session.get(Invoice, invoice.id)
        assert persisted is not None
        assert persisted.issued_at is None
        assert persisted.stripe_invoice_id is None


@pytest_asyncio.fixture
async def recovered_invoice(pricing_version: int) -> Invoice:
    """Persist an invoice awaiting provider reconciliation.

    Returns:
        The pending invoice with its previously recorded Stripe identity.

    """
    invoice = Invoice(
        pricing_version=pricing_version,
        customer_id="cus_recovered",
        stripe_invoice_id="in_recovered",
        period_end=datetime.now(UTC).replace(day=1, hour=0, minute=0, second=0, microsecond=0),
        users=7,
        database_bytes=0,
        storage_bytes=0,
    )
    async with session_scope() as session:
        session.add(invoice)
        await session.commit()
    return invoice


@pytest.fixture
def recovered_provider(
    monkeypatch: pytest.MonkeyPatch,
    recovered_invoice: Invoice,
    customer: str,
    currency: str,
    status: str,
) -> list[tuple[str, str]]:
    """Install read-only recovered Stripe state.

    Returns:
        The provider requests observed during reconciliation.

    """
    monkeypatch.setattr(env, "STRIPE_SECRET_KEY", "sk_test_invoices")
    monkeypatch.setattr(env, "STRIPE_WEBHOOK_SECRET", "whsec_invoices")
    requests: list[tuple[str, str]] = []

    async def request(
        _self: stripe.HTTPXClient,
        method: str,
        url: str,
        _headers: object,
        _post_data: str | None = None,
    ) -> tuple[bytes, int, dict[str, str]]:
        """Return provider state without accepting writes.

        Returns:
            Encoded read-only Stripe state, status 200, and empty headers.

        Raises:
            AssertionError: If reconciliation attempts a provider mutation.

        """
        path = urlsplit(url).path
        requests.append((method, path))
        assert method == "get"
        if path == "/v1/invoices/in_recovered":
            payload = {
                "id": "in_recovered",
                "object": "invoice",
                "customer": customer,
                "currency": currency,
                "status": status,
                "total": 2000,
                "metadata": {"longlink_invoice_id": str(recovered_invoice.id)},
            }
        elif path == "/v1/invoiceitems":
            payload = {"object": "list", "data": [], "has_more": False, "url": path}
        else:
            msg = f"Unexpected Stripe request: {method} {url}"
            raise AssertionError(msg)
        return json.dumps(payload).encode(), 200, {}

    monkeypatch.setattr(stripe.HTTPXClient, "request_async", request)
    return requests


@pytest.mark.parametrize(
    ("customer", "currency", "pricing_version", "status", "detail"),
    [
        ("cus_foreign", "chf", 1, "open", "Stripe invoice customer or currency does not match"),
        ("cus_recovered", "eur", 1, "open", "Stripe invoice customer or currency does not match"),
        ("cus_recovered", "chf", 999, "draft", "Invoice pricing version requires administrator review"),
    ],
)
async def test_issue_rejects_unusable_recovered_invoice(
    recovered_invoice: Invoice,
    recovered_provider: list[tuple[str, str]],
    status: str,
    detail: str,
) -> None:
    """Reject mismatched invoices or unsupported pricing without provider mutations."""
    # Arrange
    invoice = recovered_invoice

    # Act
    with pytest.raises(HTTPException) as error:
        async with session_scope() as session:
            await invoices.issue(session, invoice.id)

    # Assert
    assert error.value.status_code == HTTPStatus.CONFLICT
    assert error.value.detail == detail
    assert recovered_provider == [("get", "/v1/invoices/in_recovered"), *([("get", "/v1/invoiceitems")] if status == "draft" else [])]
    async with session_scope() as session:
        persisted = await session.get(Invoice, invoice.id)
        assert persisted is not None
        assert persisted.stripe_invoice_id == "in_recovered"
        assert persisted.issued_at is None


@pytest.mark.parametrize(
    ("pricing_version", "fault"),
    [(1, "ownership"), (2, "ownership"), (3, "ownership"), (3, "duplicate"), (3, "amount"), (3, "quantity")],
)
async def test_issue_rejects_invalid_recovered_resource_lines(monkeypatch: pytest.MonkeyPatch, pricing_version: int, fault: str) -> None:
    """Reject foreign, duplicated, or modified resource lines before provider mutations."""
    # Arrange
    invoice = Invoice(
        pricing_version=pricing_version,
        customer_id="cus_recovered",
        stripe_invoice_id="in_recovered",
        period_end=datetime.now(UTC).replace(day=1, hour=0, minute=0, second=0, microsecond=0),
        users=7,
        cpu_millicores=7000,
        database_bytes=0,
        storage_bytes=0,
    )
    async with session_scope() as session:
        session.add(invoice)
        await session.commit()

    monkeypatch.setattr(env, "STRIPE_SECRET_KEY", "sk_test_invoices")
    monkeypatch.setattr(env, "STRIPE_WEBHOOK_SECRET", "whsec_invoices")
    requests: list[tuple[str, str]] = []

    async def request(
        _self: stripe.HTTPXClient,
        method: str,
        url: str,
        _headers: object,
        _post_data: str | None = None,
    ) -> tuple[bytes, int, dict[str, str]]:
        """Expose invalid resource lines without allowing provider mutations.

        Returns:
            Encoded invalid invoice state, status 200, and empty headers.

        Raises:
            AssertionError: If reconciliation attempts to mutate the invalid invoice.

        """
        path = urlsplit(url).path
        requests.append((method, path))
        assert method == "get"
        if path == "/v1/invoices/in_recovered":
            payload = {
                "id": "in_recovered",
                "object": "invoice",
                "customer": "cus_recovered",
                "currency": "chf",
                "status": "draft",
                "total": 7000,
                "metadata": {"longlink_invoice_id": str(invoice.id)},
            }
        elif path == "/v1/invoiceitems":
            assert parse_qs(urlsplit(url).query)["invoice"] == ["in_recovered"]
            payload = {
                "object": "list",
                "url": path,
                "has_more": False,
                "data": [
                    {
                        "id": "ii_foreign",
                        "object": "invoiceitem",
                        "amount": 7001 if fault == "amount" else 7000,
                        "quantity": (7 if pricing_version == 1 else 1) + (1 if fault == "quantity" else 0),
                        "unit_amount_decimal": "1000" if pricing_version == 1 else "7000",
                        "metadata": {
                            "resource": "users" if pricing_version == 1 else "cpu",
                            "longlink_invoice_id": "00000000-0000-0000-0000-000000000001" if fault == "ownership" else str(invoice.id),
                        },
                    },
                ],
            }
            if fault == "duplicate":
                payload["data"].append({**payload["data"][0], "id": "ii_duplicate"})
        else:
            msg = f"Unexpected Stripe request: {method} {url}"
            raise AssertionError(msg)
        return json.dumps(payload).encode(), 200, {}

    monkeypatch.setattr(stripe.HTTPXClient, "request_async", request)

    # Act
    with pytest.raises(HTTPException) as error:
        async with session_scope() as session:
            await invoices.issue(session, invoice.id)

    # Assert
    assert error.value.status_code == HTTPStatus.CONFLICT
    assert error.value.detail == "Stripe invoice items require administrator review"
    assert requests == [("get", "/v1/invoices/in_recovered"), ("get", "/v1/invoiceitems")]
    async with session_scope() as session:
        persisted = await session.get(Invoice, invoice.id)
        assert persisted is not None
        assert persisted.stripe_invoice_id == "in_recovered"
        assert persisted.issued_at is None


async def test_issue_rejects_duplicate_remote_invoices_without_replacement(monkeypatch: pytest.MonkeyPatch) -> None:
    """Ambiguous provider recovery must not select an invoice or create another charge."""
    # Arrange
    invoice = Invoice(
        customer_id="cus_duplicate",
        period_end=datetime.now(UTC).replace(day=1, hour=0, minute=0, second=0, microsecond=0),
        storage_bytes=0,
    )
    async with session_scope() as session:
        session.add(invoice)
        await session.commit()
    monkeypatch.setattr(env, "STRIPE_SECRET_KEY", "sk_test_invoices")
    monkeypatch.setattr(env, "STRIPE_WEBHOOK_SECRET", "whsec_invoices")
    requests: list[tuple[str, str]] = []

    async def request(
        _self: stripe.HTTPXClient,
        method: str,
        url: str,
        _headers: object,
        _post_data: str | None = None,
    ) -> tuple[bytes, int, dict[str, str]]:
        """Expose two valid finalized invoices with the same local recovery identity.

        Returns:
            Encoded duplicate finalized invoice state, status 200, and empty headers.

        """
        path = urlsplit(url).path
        requests.append((method, path))
        assert (method, path) == ("get", "/v1/invoices")
        payload = {
            "object": "list",
            "url": path,
            "has_more": False,
            "data": [
                {
                    "id": remote_id,
                    "object": "invoice",
                    "customer": "cus_duplicate",
                    "currency": "chf",
                    "status": "open",
                    "metadata": {"longlink_invoice_id": str(invoice.id)},
                }
                for remote_id in ("in_first", "in_second")
            ],
        }
        return json.dumps(payload).encode(), 200, {}

    monkeypatch.setattr(stripe.HTTPXClient, "request_async", request)

    # Act
    with pytest.raises(HTTPException) as error:
        async with session_scope() as session:
            await invoices.issue(session, invoice.id)

    # Assert
    assert error.value.status_code == HTTPStatus.CONFLICT
    assert error.value.detail == "Duplicate Stripe invoices require administrator review"
    assert requests == [("get", "/v1/invoices")]
    async with session_scope() as session:
        persisted = await session.get(Invoice, invoice.id)
        assert persisted is not None
        assert persisted.issued_at is None
        assert persisted.stripe_invoice_id is None


async def test_polling_rolls_back_failed_invoice_and_commits_next_invoice(monkeypatch: pytest.MonkeyPatch) -> None:
    """One failed issuance rolls back independently without blocking other pending invoices."""
    # Arrange
    issued_at = datetime.now(UTC)
    period_end = issued_at.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    first = Invoice(customer_id="cus_first", period_end=period_end, users=7, database_bytes=0, storage_bytes=0)
    second = Invoice(customer_id="cus_second", period_end=period_end, users=8, database_bytes=0, storage_bytes=0)
    async with session_scope() as session:
        session.add_all([first, second])
        await session.commit()

    monkeypatch.setattr(env, "STRIPE_SECRET_KEY", "sk_test_invoices")
    monkeypatch.setattr(env, "STRIPE_WEBHOOK_SECRET", "whsec_invoices")
    attempted: list[UUID] = []
    sleeping = asyncio.Event()
    stopped = asyncio.Event()

    async def issue(session: AsyncSession, invoice_id: UUID) -> None:
        """Flush real writes, failing whichever pending invoice is encountered first.

        Raises:
            RuntimeError: For the first pending invoice, after flushing its real database writes.

        """
        attempted.append(invoice_id)
        invoice = await session.get(Invoice, invoice_id)
        assert invoice is not None
        invoice.issued_at = issued_at
        invoice.stripe_invoice_id = f"in_{invoice_id.hex}"
        await session.flush()
        if len(attempted) == 1:
            msg = "issuance interrupted after local write"
            raise RuntimeError(msg)

    async def sleep(_delay: float) -> None:
        """Park the poller after its first complete cycle until cancellation."""
        sleeping.set()
        await stopped.wait()

    monkeypatch.setattr(invoices, "issue", issue)
    monkeypatch.setattr(invoices, "asyncio", SimpleNamespace(sleep=sleep))

    # Act
    task = asyncio.create_task(invoices.run())
    try:
        await asyncio.wait_for(sleeping.wait(), timeout=5)

        # Assert
        assert sorted(attempted) == sorted([first.id, second.id])
    finally:
        task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await asyncio.wait_for(task, timeout=5)

    # Assert
    async with session_scope() as session:
        failed = await session.get(Invoice, attempted[0])
        assert failed is not None
        assert failed.issued_at is None
        assert failed.stripe_invoice_id is None
    async with session_scope() as session:
        succeeded = await session.get(Invoice, attempted[1])
        assert succeeded is not None
        assert succeeded.issued_at == issued_at
        assert succeeded.stripe_invoice_id == f"in_{attempted[1].hex}"


@pytest_asyncio.fixture
async def due_organizations(users: tuple[User, User, User]) -> tuple[Organization, Organization]:
    """Persist two Organizations due for the same closed billing period.

    Returns:
        The Organizations whose invoice boundaries are due.

    """
    first = await create_organization(users[0])
    second = await create_organization(users[1])
    period_end = datetime.now(UTC).replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    async with session_scope() as session:
        for organization_id in (first.id, second.id):
            organization = first if organization_id == first.id else second
            organization.stripe_customer_id = f"cus_{organization_id.hex}"
            organization.stripe_payment_method_id = "pm_authorized"
            organization.provisioned_at = period_end
            organization.invoice_due_at = period_end
            session.add(organization)
        await session.commit()
    return first, second


class InvoicePolling:
    """Synchronize billing cycles while retaining due Organizations and fault observations."""

    def __init__(self, organizations: tuple[Organization, Organization]) -> None:
        """Configure the polling targets and cycle synchronization."""
        self.organizations = organizations
        self.failed = asyncio.Event()
        self.checkpoints: asyncio.Queue[None] = asyncio.Queue()
        self.resume = asyncio.Event()

    async def sleep(self, _delay: float) -> None:
        """Park the poller after a completed cycle."""
        await self.checkpoints.put(None)
        await self.resume.wait()
        self.resume.clear()

    async def advance(self) -> None:
        """Resume the poller and wait until the next cycle completes."""
        self.resume.set()
        await asyncio.wait_for(self.checkpoints.get(), timeout=5)


@pytest_asyncio.fixture
async def invoice_polling_cycle(
    failure: str,
    due_organizations: tuple[Organization, Organization],
    monkeypatch: pytest.MonkeyPatch,
) -> AsyncGenerator[InvoicePolling]:
    """Own the poller and the one-shot SQL interruption listener.

    Yields:
        The controlled polling lifecycle retained across database recovery.

    """
    poller = InvoicePolling(due_organizations)
    async with session_scope() as session:
        engine = session.bind
    assert isinstance(engine, AsyncEngine)

    def interrupt_database(statement: str, **_kwargs: object) -> None:
        """Fail one actual SQL operation before the database executes it.

        Raises:
            RuntimeError: At the configured one-shot database interruption point.

        """
        target = "INSERT INTO invoices" if failure == "capture" else "SELECT organizations.id"
        if not poller.failed.is_set() and statement.startswith(target):
            poller.failed.set()
            msg = "private database parameters"
            raise RuntimeError(msg)

    monkeypatch.setattr(env, "STRIPE_SECRET_KEY", "sk_test_invoices")
    monkeypatch.setattr(env, "STRIPE_WEBHOOK_SECRET", "whsec_invoices")

    async def request(_self: stripe.HTTPXClient, *_args: object, **_kwargs: object) -> tuple[bytes, int, dict[str, str]]:
        """Keep captured invoices pending while replacing only external Stripe HTTP.

        Raises:
            RuntimeError: Always, to keep invoices pending after provider unavailability.

        """
        msg = "private provider credentials"
        raise RuntimeError(msg)

    monkeypatch.setattr(stripe.HTTPXClient, "request_async", request)
    monkeypatch.setattr(invoices, "asyncio", SimpleNamespace(sleep=poller.sleep))

    event.listen(engine.sync_engine, "before_cursor_execute", interrupt_database, named=True)
    task = asyncio.create_task(invoices.run())
    try:
        await asyncio.wait_for(poller.checkpoints.get(), timeout=5)
        yield poller
    finally:
        task.cancel()
        try:
            with contextlib.suppress(asyncio.CancelledError):
                await asyncio.wait_for(task, timeout=5)
        finally:
            event.remove(engine.sync_engine, "before_cursor_execute", interrupt_database)


@pytest.mark.parametrize("failure", ["capture", "query"])
async def test_polling_recovers_database_failures_without_losing_due_months(
    failure: str,
    invoice_polling_cycle: InvoicePolling,
) -> None:
    """Rollback failed captures and retry query failures on the next poll."""
    # Arrange
    first, second = invoice_polling_cycle.organizations
    period_end = first.invoice_due_at

    # Assert
    assert invoice_polling_cycle.failed.is_set()
    async with session_scope() as session:
        result = await session.scalars(select(Invoice))
        captured = result.all()
        assert len(captured) == (1 if failure == "capture" else 0)
        result = await session.scalars(select(Organization).where(col(Organization.id).in_([first.id, second.id])))
        organizations = result.all()
        assert sum(organization.invoice_due_at == period_end for organization in organizations) == (1 if failure == "capture" else 2)

    # Act
    await invoice_polling_cycle.advance()

    # Assert
    async with session_scope() as session:
        result = await session.scalars(select(Invoice))
        captured = result.all()
        assert sorted(invoice.organization_id for invoice in captured) == sorted([first.id, second.id])
        assert all(invoice.period_end == period_end and invoice.issued_at is None for invoice in captured)
        result = await session.scalars(select(Organization).where(col(Organization.id).in_([first.id, second.id])))
        organizations = result.all()
        assert all(organization.invoice_due_at == invoices.dates.next_month(period_end) for organization in organizations)
