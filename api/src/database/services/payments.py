import stripe
from uuid import UUID, uuid4
from fastapi import HTTPException
from datetime import UTC, datetime
from src.utils import dates
from src.models import pricing
from src.environments import env
from src.models.roles import OrganizationRoles
from src.database.services import organizations
from sqlalchemy.ext.asyncio import AsyncSession
from src.database.models.organizations import Organization


async def save_card(organization: Organization, hosted: stripe.checkout.Session, connection: stripe.StripeClient) -> None:
    """Save the verified invoice payment method directly on its Organization."""
    if organization.stripe_customer_id is None:
        return
    # A delayed or unrelated Checkout cannot replace this Organization's default card.
    if (
        hosted.id != organization.stripe_checkout_id
        or hosted.customer != organization.stripe_customer_id
        or hosted.mode != "setup"
        or hosted.status != "complete"
        or not isinstance(hosted.setup_intent, str)
    ):
        return

    # Verify the completed setup intent before retaining its payment method.
    intent = await connection.v1.setup_intents.retrieve_async(hosted.setup_intent)
    await save_setup_intent(organization, intent, connection)


async def save_setup_intent(organization: Organization, intent: stripe.SetupIntent, connection: stripe.StripeClient) -> None:
    """Set the invoice card from a successful setup for this customer.

    Raises:
        HTTPException: If the setup is incomplete or belongs to another customer.

    """
    # Only a successful setup for this customer authorizes future invoice payments.
    if (
        organization.stripe_customer_id is None
        or intent.status != "succeeded"
        or intent.customer != organization.stripe_customer_id
        or not isinstance(intent.payment_method, str)
    ):
        raise HTTPException(status_code=409, detail="Card registration is not complete")

    # Stripe retains payment details; the local reference permits usage beyond the free allowance.
    await connection.v1.customers.update_async(
        organization.stripe_customer_id,
        {"invoice_settings": {"default_payment_method": intent.payment_method}},
        options={"idempotency_key": f"card:{intent.id}"},
    )

    # First registration cannot charge for months before payment authorization.
    if organization.stripe_payment_method_id is None or organization.invoice_due_at is None:
        deadline = dates.next_month(datetime.now(UTC))
        organization.invoice_due_at = max(organization.invoice_due_at or deadline, deadline)
    organization.stripe_payment_method_id = intent.payment_method


async def _lock_checkout_owner(session: AsyncSession, organization_id: UUID, user_id: UUID) -> Organization:
    """Lock the Organization and verify its active checkout owner.

    Returns:
        The locked Organization authorized for the checkout owner.

    Raises:
        HTTPException: With status 403 if the Organization or active owner is unavailable.

    """
    # Preserve the checkout lock order and authorization errors before checking deletion.
    organization = await organizations.lock(session, organization_id)
    await organizations.locked_membership(session, user_id, organization_id, OrganizationRoles.owner)
    if organization.deleted_at is not None:
        raise HTTPException(status_code=403, detail="Organization unavailable")
    return organization


async def _checkout_customer(
    session: AsyncSession,
    organization_id: UUID,
    user_id: UUID,
    connection: stripe.StripeClient,
) -> Organization:
    """Persist a missing Stripe customer and reauthorize after releasing ownership locks.

    Returns:
        The locked Organization with a durable Stripe customer reference.

    """
    # Serialize card registration with membership changes and deletion before contacting Stripe.
    organization = await _lock_checkout_owner(session, organization_id, user_id)

    # Persist the Organization's customer before creating its hosted card-registration attempt.
    if organization.stripe_customer_id is None:
        customer = await connection.v1.customers.create_async(
            {"name": organization.name, "metadata": {"organization_id": str(organization.id)}},
            options={"idempotency_key": f"customer:{organization.id}"},
        )

        # Persist the idempotent customer before reacquiring local ownership locks.
        organization.stripe_customer_id = customer.id
        await session.commit()
        organization = await _lock_checkout_owner(session, organization.id, user_id)
    return organization


async def checkout(session: AsyncSession, organization_id: UUID, user_id: UUID, connection: stripe.StripeClient) -> str:
    """Create or reuse an owner-authorized, durable hosted card-registration attempt.

    Returns:
        The hosted checkout URL, or the return URL if registration already completed.

    Raises:
        HTTPException: With status 409 for conflicting checkout or customer state, or 503 for a missing hosted URL.

    """
    organization = await _checkout_customer(session, organization_id, user_id, connection)

    # Reuse open attempts and recover completed setup when a webhook was delayed.
    if organization.stripe_checkout_id is not None:
        existing = await connection.v1.checkout.sessions.retrieve_async(organization.stripe_checkout_id)

        # Reuse a live checkout instead of creating competing card-registration sessions.
        if existing.status == "open":
            if existing.url is None:
                raise HTTPException(status_code=503, detail="Checkout URL unavailable")
            return existing.url
        await save_card(organization, existing, connection)

        # Closed checkout attempts no longer own the next registration request.
        organization.stripe_checkout_id = None
        organization.stripe_checkout_key = uuid4()

    # Persist the attempt before contacting Stripe, then reauthorize after releasing the lock.
    if organization.stripe_checkout_key is None:
        organization.stripe_checkout_key = uuid4()
    await session.commit()
    organization = await _lock_checkout_owner(session, organization.id, user_id)

    # Another request may have published a checkout while the lock was released.
    if organization.stripe_checkout_id is not None:
        existing = await connection.v1.checkout.sessions.retrieve_async(organization.stripe_checkout_id)
        if existing.status == "open" and existing.url is not None:
            return existing.url
        raise HTTPException(status_code=409, detail="Card registration already started. Refresh usage.")

    # Customer creation can race with Organization removal while remote I/O runs.
    if organization.stripe_customer_id is None:
        raise HTTPException(status_code=409, detail="Stripe customer unavailable. Refresh usage.")

    # Hosted consent covers the published month-end usage charges, not a subscription or immediate payment.
    return_url = f"{env.PUBLIC_URL}/orgs/{organization.id}/settings#payment-methods"
    hosted = await connection.v1.checkout.sessions.create_async(
        {
            "mode": "setup",
            "currency": "chf",
            "customer": organization.stripe_customer_id,
            "client_reference_id": str(organization.id),
            "allowed_payment_method_types": ["card"],
            "setup_intent_data": {"metadata": {"organization_id": str(organization.id)}},
            "custom_text": {
                "submit": {
                    # Hosted checkout records consent to usage-based monthly charges.
                    "message": "By saving your card, you authorize LongLink to charge it monthly for your organization's "
                    f"month-end application and database CPU at CHF {pricing.CPU_MONTHLY_PRICE / 100:f}/vCPU, "
                    f"RAM at CHF {pricing.RAM_GIB_MONTHLY_PRICE / 100:f}/GiB, "
                    f"and file storage plus database disk at CHF {pricing.STORAGE_GIB_MONTHLY_PRICE / 100:f}/GiB. "
                    "No payment is taken now.",
                },
            },
            # Both outcomes return to the same Organization billing page.
            "success_url": return_url,
            "cancel_url": return_url,
        },
        options={"idempotency_key": f"card-checkout:{organization.stripe_checkout_key}"},
    )
    organization.stripe_checkout_id = hosted.id

    # Recovered remote attempts may already be complete or expired.
    if hosted.status != "open":
        await save_card(organization, hosted, connection)
        return return_url
    if hosted.url is None:
        raise HTTPException(status_code=503, detail="Checkout URL unavailable")
    return hosted.url
