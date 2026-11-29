// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import { act } from 'react';
import { flushSync } from 'react-dom';
import { it, expect, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import { withMounted } from '../../../render';
import { createRoot } from 'react-dom/client';
import { ApiBoundary } from '@/components/api';
import { ApiErrorContext } from '@/lib/errors';
import { AppearanceProvider } from '@/components/appearance';
import * as schemas from '@/lib/generated/platform-api-v1/zod.gen';
import PaymentMethods from '@/platform/routes/orgs/payment-methods';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';

it('loads cards only with management access and hides them even when a refresh finishes after revocation', async () => {
    // Arrange
    const base = '/api/v1/organizations/00000000-0000-4000-8000-000000000002';
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    const reportError = vi.fn();
    const requests: string[] = [];
    const card = { id: 'pm_private', brand: 'visa', last4: '4242', exp_month: 12, exp_year: 2030, is_default: true };
    let finishRefresh: (response: Response) => void = () => {};
    const refresh = new Promise<Response>((resolve) => {
        finishRefresh = resolve;
    });
    let cardReads = 0;
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        const path = new URL(request.url).pathname;
        requests.push(`${request.method} ${path}`);

        if (request.method === 'GET' && path === `${base}/usage`) {
            return Response.json({
                users: 1,
                status: 'running',
                solutions: 1,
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
            cardReads++;
            return cardReads === 1 ? Response.json([card]) : refresh;
        }
        throw new Error(`Unexpected request: ${request.method} ${path}`);
    });
    const output = document.createElement('section');
    document.body.append(output);
    const root = createRoot(output);

    /** Changes access without replacing the section's query cache or component lifetime. */
    function render(canManage: boolean) {
        flushSync(() => {
            root.render(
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
        });
    }

    try {
        // Act
        render(false);

        // Assert
        await vi.waitFor(() =>
            expect(output.textContent).toContain('An organization owner can view and register cards.')
        );
        expect(requests).toEqual([`GET ${base}/usage`]);
        expect(output.querySelector('button')).toBeNull();
        expect(output.querySelector('table')).toBeNull();

        // Act
        render(true);

        // Assert
        await vi.waitFor(() => expect(output.querySelector('table')?.textContent).toContain('4242'));
        expect(output.textContent).toContain('12/2030');
        expect(output.querySelector('button')?.textContent).toBe('Add card');
        expect(requests).toEqual([`GET ${base}/usage`, `GET ${base}/cards`]);

        // Act
        const refreshing = client.invalidateQueries({ queryKey: ['api', `${base}/cards`], exact: true });
        await vi.waitFor(() => expect(cardReads).toBe(2));
        render(false);

        // Assert
        expect(output.querySelector('table')).toBeNull();
        expect(output.textContent).not.toContain('4242');
        expect(output.textContent).not.toContain('12/2030');
        expect(output.querySelector('button')).toBeNull();

        // Act
        finishRefresh(Response.json([{ ...card, last4: '9876' }]));
        await refreshing;

        // Assert
        await vi.waitFor(() =>
            expect(output.textContent).toContain('An organization owner can view and register cards.')
        );
        expect(output.textContent).not.toContain('9876');
        expect(output.querySelector('table')).toBeNull();
        expect(output.querySelector('button')).toBeNull();
        expect(requests).toEqual([`GET ${base}/usage`, `GET ${base}/cards`, `GET ${base}/cards`]);
        expect(reportError).not.toHaveBeenCalled();
    } finally {
        finishRefresh(Response.json([]));
        root.unmount();
        output.remove();
        client.clear();
        transport.mockRestore();
    }
});

it('attempts checkout offline, guards rapid activation, and completes a retry after section unmount', async () => {
    // Arrange
    const base = '/api/v1/organizations/00000000-0000-4000-8000-000000000002';
    const client = new QueryClient({
        defaultOptions: { queries: { retry: false, refetchOnMount: false }, mutations: { retry: 2, retryDelay: 0 } }
    });
    const reportError = vi.fn();
    let finish: (response: Response) => void = () => {};
    const checkout = new Promise<Response>((resolve) => {
        finish = resolve;
    });
    let finishRetry: (response: Response) => void = () => {};
    const retry = new Promise<Response>((resolve) => {
        finishRetry = resolve;
    });
    const requests: string[] = [];
    const destination = 'https://checkout.stripe.com/c/setup_123';
    const wasOnline = onlineManager.isOnline();

    // Keep the real checkout transport and submission lifecycle behind a controlled HTTP response.
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        const path = new URL(request.url).pathname;

        if (request.method !== 'POST' || path !== `${base}/cards/checkout`) {
            throw new Error(`Unexpected request: ${request.method} ${path}`);
        }

        requests.push(path);
        return requests.length === 1 ? checkout : retry;
    });
    const navigate = vi.spyOn(window.location, 'assign').mockImplementation(() => {});

    client.setQueryData(
        ['api', `${base}/usage`],
        schemas.zOrganizationUsage.parse({
            users: 1,
            status: 'running',
            solutions: 1,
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

    try {
        await withMounted(
            <QueryClientProvider client={client}>
                <ApiErrorContext value={reportError}>
                    <PaymentMethods base={base} canManage />
                </ApiErrorContext>
            </QueryClientProvider>,
            async (output) => {
                const register = Array.from(output.querySelectorAll('button')).find(
                    (button) => button.textContent === 'Add card'
                );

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

                // A failed checkout must report once, release the guard, and leave registration usable.
                await act(async () => finish(Response.json({ detail: 'Checkout unavailable' }, { status: 503 })));
                await vi.waitFor(() => expect(register.disabled).toBe(false));
                expect(reportError).toHaveBeenCalledOnce();
                expect(navigate).not.toHaveBeenCalled();

                await act(async () => register.click());
                await act(async () => {
                    await vi.waitFor(() => expect(requests).toHaveLength(2));
                    await vi.waitFor(() => expect(register.disabled).toBe(true));
                });
                expect(navigate).not.toHaveBeenCalled();
                expect(reportError).toHaveBeenCalledOnce();
            }
        );

        // Act
        await act(async () => finishRetry(Response.json({ url: destination })));

        // Assert
        await vi.waitFor(() => expect(navigate).toHaveBeenCalledExactlyOnceWith(destination));
        expect(requests).toHaveLength(2);
        expect(reportError).toHaveBeenCalledOnce();
    } finally {
        onlineManager.setOnline(wasOnline);
        finish(Response.json({ detail: 'Checkout unavailable' }, { status: 503 }));
        finishRetry(Response.json({ url: destination }));
        transport.mockRestore();
        navigate.mockRestore();
        client.clear();
    }
});
