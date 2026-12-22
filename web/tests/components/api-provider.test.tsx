// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { act, StrictMode, useEffect } from 'react';
import { toast } from 'sonner';
import { expect, it, vi } from 'vitest';
import { z } from 'zod';

import { ApiProvider } from '@/components/api';
import { ApiError } from '@/lib/api';
import { useApiError } from '@/lib/errors';
import { apiQueryOptions } from '@/lib/react-query';

import { mountRoot, withMounted } from '../render';

/** Reports a workflow failure discovered by an initial mounted effect. */
function InitialFailure({ failure }: { failure: ApiError }) {
    const reportError = useApiError();

    useEffect(() => {
        reportError(failure);
    }, [failure, reportError]);

    return null;
}

it('keeps pending feedback and its dismissal when document appearance and direction change', async () => {
    const html = document.documentElement;
    const initialTheme = html.dataset.theme;
    const initialDirection = html.getAttribute('dir');

    try {
        html.dataset.theme = 'light';
        html.dir = 'ltr';

        await withMounted(
            <ApiProvider platformSession>
                <InitialFailure failure={new ApiError('Update rejected', 403)} />
            </ApiProvider>,
            async () => {
                await vi.waitFor(() =>
                    expect(document.querySelector('[data-sonner-toast]')?.textContent).toContain('Update rejected')
                );
                const notification = document.querySelector('[data-sonner-toast]');

                for (const theme of ['dark', 'light', 'system']) {
                    await act(async () => {
                        html.dataset.theme = theme;
                        html.dir = theme === 'dark' ? 'rtl' : 'ltr';
                    });
                    await vi.waitFor(() => {
                        expect(document.querySelector('[data-sonner-toast]')).toBe(notification);
                    });
                }

                await act(async () =>
                    notification?.querySelector<HTMLButtonElement>('[aria-label="Close toast"]')?.click()
                );
                await vi.waitFor(() => expect(document.querySelector('[data-sonner-toast]')).toBeNull());
            }
        );
    } finally {
        if (initialTheme === undefined) delete html.dataset.theme;
        else html.dataset.theme = initialTheme;

        if (initialDirection === null) html.removeAttribute('dir');
        else html.setAttribute('dir', initialDirection);
    }
});

it('keeps initial direct-error feedback through the document StrictMode effect replay', async () => {
    const failure = new ApiError('Initial write rejected', 403);
    const root = mountRoot();

    try {
        await root.render(
            <StrictMode>
                <ApiProvider platformSession>
                    <InitialFailure failure={failure} />
                </ApiProvider>
            </StrictMode>
        );
        await vi.waitFor(() => {
            expect(document.querySelectorAll('[data-sonner-toast]')).toHaveLength(1);
            expect(document.querySelector('[data-sonner-toast]')?.textContent).toContain('Initial write rejected');
        });
    } finally {
        await root.unmount();
    }

    await vi.waitFor(() => expect(toast.getToasts()).toHaveLength(0));
});

const orderSchema = z.object({ name: z.string() });

function pendingQuery() {
    const signals: AbortSignal[] = [];
    let effects = 0;
    const observed: { client?: ReturnType<typeof useQueryClient> } = {};
    const { promise: response, resolve: finish } = Promise.withResolvers<null>();

    function PendingQuery() {
        const queryClient = useQueryClient();
        useEffect(() => {
            effects += 1;
            observed.client = queryClient;
            queryClient.setQueryData(['api', 'retained'], 'Cached document');
            const pending = queryClient.query({
                queryKey: ['api', 'pending'],
                queryFn: async (context) => {
                    signals.push(context.signal);
                    return response;
                }
            });
            void Promise.allSettled([pending]);
        }, [queryClient]);
        return null;
    }
    return {
        PendingQuery,
        signals,
        observed,
        finish,
        get effects() {
            return effects;
        }
    };
}

async function replay(root: ReturnType<typeof mountRoot>, pending: ReturnType<typeof pendingQuery>) {
    const { PendingQuery, signals, observed } = pending;
    // Act
    await root.render(
        <StrictMode>
            <ApiProvider platformSession={false}>
                <PendingQuery />
            </ApiProvider>
        </StrictMode>
    );
    await Promise.resolve();

    // Assert
    expect(pending.effects).toBe(2);
    expect(signals).toHaveLength(1);
    expect(signals[0].aborted).toBe(false);
    expect(observed.client?.getQueryData(['api', 'retained'])).toBe('Cached document');
}

it('retains its query runtime through StrictMode replay and clears it after unmount', async () => {
    // Arrange
    const root = mountRoot();
    const pending = pendingQuery();
    try {
        await replay(root, pending);
        // Act
        await root.render(null);
        await Promise.resolve();

        // Assert
        expect(pending.signals[0].aborted).toBe(true);
        expect(pending.observed.client?.getQueryCache().getAll()).toEqual([]);
    } finally {
        await root.unmount();
        pending.finish(null);
    }
});

/** Reads the same resource from independent observers. */
function Orders() {
    const orders = useQuery(apiQueryOptions('/api/v1/orders', orderSchema));

    return (
        <>
            <p>{orders.data?.name ?? (orders.error ? 'Read failed' : 'Loading')}</p>
            <button
                type="button"
                onClick={() => {
                    void orders.refetch();
                }}
            >
                Reload orders
            </button>
        </>
    );
}

async function expectSharedFailure(output: HTMLElement) {
    // Assert
    await vi.waitFor(() => {
        expect(document.querySelectorAll('[data-sonner-toast]')).toHaveLength(1);
        expect(document.querySelector('[data-sonner-toast]')?.textContent).toContain('Orders unavailable');
        expect(Array.from(output.querySelectorAll('p'), (element) => element.textContent)).toEqual([
            'Read failed',
            'Read failed'
        ]);
    });
    expect(document.querySelector('[data-sonner-toast][data-type="error"] [data-icon] svg')).not.toBeNull();
    expect(document.querySelector('[aria-live="polite"]')?.textContent).toContain('Orders unavailable');
}

async function retryOrders(output: HTMLElement) {
    // Act
    await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Close toast"]')?.click());

    // Assert
    await vi.waitFor(() => expect(document.querySelector('[data-sonner-toast]')).toBeNull());

    // Act
    await act(async () => output.querySelector<HTMLButtonElement>('button')?.click());

    // Assert
    await vi.waitFor(() => {
        expect(Array.from(output.querySelectorAll('p'), (element) => element.textContent)).toEqual([
            'Recovered orders',
            'Recovered orders'
        ]);
    });
    expect(document.querySelector('[data-sonner-toast]')).toBeNull();
}

it('reports one failed GET shared by observers, supports dismissal, and recovers through refetch', async () => {
    // Arrange
    const transport = vi
        .spyOn(globalThis, 'fetch')
        .mockRejectedValue(new Error('Unexpected request'))
        .mockResolvedValueOnce(Response.json({ detail: 'Orders unavailable' }, { status: 503 }))
        .mockResolvedValueOnce(Response.json({ name: 'Recovered orders' }));

    const root = mountRoot();
    try {
        // Act
        await root.render(
            <ApiProvider platformSession>
                <Orders />
                <Orders />
            </ApiProvider>
        );

        await expectSharedFailure(root.output);
        expect(transport).toHaveBeenCalledTimes(1);
        await retryOrders(root.output);
        expect(transport).toHaveBeenCalledTimes(2);
    } finally {
        await root.unmount();
        transport.mockRestore();
    }
});
