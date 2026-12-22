// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { noop } from 'es-toolkit';
import { act } from 'react';
import { MemoryRouter } from 'react-router';
import { expect, it, vi } from 'vitest';

import { ApiBoundary } from '@/components/api';
import { AppearanceProvider } from '@/components/appearance';
import { ApiErrorContext } from '@/lib/errors';
import * as schemas from '@/lib/generated/platform-api-v1/zod.gen';
import PaymentMethods from '@/platform/routes/orgs/payment-methods';

import { mountRoot, withMounted } from '../../../render';

const base = '/api/v1/organizations/00000000-0000-4000-8000-000000000002';
const card = { id: 'pm_private', brand: 'visa', last4: '4242', exp_month: 12, exp_year: 2030, is_default: true };
function cardRequests() {
    const requests: string[] = [];
    const { promise: refresh, resolve: finishRefresh } = Promise.withResolvers<Response>();
    let cardReads = 0;
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        const path = new URL(request.url).pathname;
        requests.push(`${request.method} ${path}`);

        if (request.method === 'GET' && path === `${base}/usage`) {
            return Response.json({
                status: 'running',
                database_state: 'available',
                solutions: 1,
                max_solutions: 100,
                stripe_enabled: true,
                has_payment_method: true,
                compute_cpu_millicores: 1000,
                compute_ram_bytes: 1e9,
                storage_bytes: 1e9,
                database_cpu_millicores: 100,
                database_ram_bytes: 1e8,
                database_storage_bytes: 1e8
            });
        }
        if (request.method === 'GET' && path === `${base}/cards`) {
            cardReads += 1;
            return cardReads === 1 ? Response.json([card]) : refresh;
        }
        throw new Error(`Unexpected request: ${request.method} ${path}`);
    });
    return {
        requests,
        finishRefresh,
        transport,
        get cardReads() {
            return cardReads;
        }
    };
}

function cardSection() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    const reportError = vi.fn<(error: unknown) => void>();
    const cards = cardRequests();
    const root = mountRoot();
    const { output } = root;

    /** Changes access without replacing the section's query cache or component lifetime. */
    async function render(canManage: boolean) {
        await root.render(
            <MemoryRouter>
                <AppearanceProvider preference={{ theme: 'dark' }}>
                    <QueryClientProvider client={client}>
                        <ApiErrorContext value={reportError}>
                            <ApiBoundary>
                                <PaymentMethods base={base} canManage={canManage} />
                            </ApiBoundary>
                        </ApiErrorContext>
                    </QueryClientProvider>
                </AppearanceProvider>
            </MemoryRouter>
        );
    }
    return {
        client,
        reportError,
        output,
        render,
        cards,
        async [Symbol.asyncDispose]() {
            cards.finishRefresh(Response.json([]));
            await root.unmount();
            client.clear();
            cards.transport.mockRestore();
        }
    };
}

type Section = ReturnType<typeof cardSection>;

async function grantAccess({ render, output, cards: { requests } }: Section) {
    // Act
    await render(false);

    // Assert
    await vi.waitFor(() => expect(output.textContent).toContain('An organization owner can view and register cards.'));
    expect(requests).toEqual([`GET ${base}/usage`]);
    expect(output.querySelector('button')).toBeNull();
    expect(output.querySelector('table')).toBeNull();

    // Act
    await render(true);

    // Assert
    await vi.waitFor(() => expect(output.querySelector('table')?.textContent).toContain('4242'));
    expect(output.textContent).toContain('12/2030');
    expect(output.querySelector('button')?.textContent).toBe('Add card');
    expect(requests).toEqual([`GET ${base}/usage`, `GET ${base}/cards`]);
}

async function revokeAccess({ client, cards, render, output }: Section) {
    // Act
    const refreshing = client.invalidateQueries({ queryKey: ['api', `${base}/cards`], exact: true });
    await vi.waitFor(() => expect(cards.cardReads).toBe(2));
    await render(false);

    // Assert
    expect(output.querySelector('table')).toBeNull();
    expect(output.textContent).not.toContain('4242');
    expect(output.textContent).not.toContain('12/2030');
    expect(output.querySelector('button')).toBeNull();

    // Act
    cards.finishRefresh(Response.json([{ ...card, last4: '9876' }]));
    await refreshing;
}

it('loads cards only with management access and hides them even when a refresh finishes after revocation', async () => {
    // Arrange
    await using section = cardSection();
    const {
        output,
        cards: { requests },
        reportError
    } = section;
    await grantAccess(section);
    await revokeAccess(section);
    // Assert
    await vi.waitFor(() => expect(output.textContent).toContain('An organization owner can view and register cards.'));
    expect(output.textContent).not.toContain('9876');
    expect(output.querySelector('table')).toBeNull();
    expect(output.querySelector('button')).toBeNull();
    expect(requests).toEqual([`GET ${base}/usage`, `GET ${base}/cards`, `GET ${base}/cards`]);
    expect(reportError).not.toHaveBeenCalled();
});

function checkoutClient() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnMount: false } } });
    client.setQueryData(
        ['api', `${base}/usage`],
        schemas.zOrganizationUsage.parse({
            status: 'running',
            database_state: 'available',
            solutions: 1,
            max_solutions: 10,
            stripe_enabled: true,
            has_payment_method: false,
            compute_cpu_millicores: 1000,
            compute_ram_bytes: 1e9,
            storage_bytes: 1e9,
            database_cpu_millicores: 100,
            database_ram_bytes: 1e8,
            database_storage_bytes: 1e8
        })
    );
    client.setQueryData(
        ['api', `${base}/cards`],
        [{ id: 'pm_legacy', brand: 'visa', last4: '4242', exp_month: 12, exp_year: 2030, is_default: true }]
    );
    return client;
}

const destination = 'https://checkout.stripe.com/c/setup_123';
function checkoutSession() {
    const reportError = vi.fn<(error: unknown) => void>();
    const { promise: checkout, resolve: finish } = Promise.withResolvers<Response>();
    const requests: string[] = [];
    const wasOnline = onlineManager.isOnline();

    // Keep the real checkout transport and submission lifecycle behind a controlled HTTP response.
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        const path = new URL(request.url).pathname;

        if (request.method !== 'POST' || path !== `${base}/cards/checkout`) {
            throw new Error(`Unexpected request: ${request.method} ${path}`);
        }

        requests.push(path);
        return requests.length === 1 ? checkout : Response.json({ url: destination });
    });
    const navigate = vi.spyOn(window.location, 'assign').mockImplementation(noop);
    return {
        requests,
        reportError,
        finish,
        navigate,
        [Symbol.dispose]() {
            onlineManager.setOnline(wasOnline);
            finish(Response.json({ detail: 'Checkout unavailable' }, { status: 503 }));
            transport.mockRestore();
            navigate.mockRestore();
        }
    };
}

async function offlineCheckout(output: HTMLElement, { requests, navigate }: ReturnType<typeof checkoutSession>) {
    const register = [...output.querySelectorAll('button')].find((button) => button.textContent === 'Add card');

    if (!register) throw new Error('Expected card registration');

    // Same-tick activations must not create multiple hosted checkout sessions.
    // Act
    await act(async () => {
        onlineManager.setOnline(false);
        register.click();
        register.click();
    });
    // Assert
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    await vi.waitFor(() => expect(register.disabled).toBe(true));
    expect(navigate).not.toHaveBeenCalled();
    return register;
}

it('attempts checkout offline, guards rapid activation, and permits retry after a failed registration', async () => {
    // Arrange
    const client = checkoutClient();
    using session = checkoutSession();
    const { requests, reportError, navigate, finish } = session;
    await withMounted(
        <ApiErrorContext value={reportError}>
            <PaymentMethods base={base} canManage />
        </ApiErrorContext>,
        async (output) => {
            const register = await offlineCheckout(output, session);
            // A failed checkout must report once, release the guard, and leave registration usable.
            await act(async () => finish(Response.json({ detail: 'Checkout unavailable' }, { status: 503 })));
            await vi.waitFor(() => expect(register.disabled).toBe(false));
            expect(reportError).toHaveBeenCalledOnce();
            expect(navigate).not.toHaveBeenCalled();

            await act(async () => register.click());
            await vi.waitFor(() => expect(navigate).toHaveBeenCalledExactlyOnceWith(destination));
            expect(requests).toHaveLength(2);
            expect(reportError).toHaveBeenCalledOnce();
        },
        { client }
    );
});
