// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import { act } from 'react';
import { Link, Route, Routes } from 'react-router';
import { expect, it, vi } from 'vitest';
import { z } from 'zod';

import { ApiBoundary } from '@/components/api';
import Platform from '@/components/layouts/platform';
import { ApiErrorContext } from '@/lib/errors';
import { useApi } from '@/lib/hooks/use-api';

import { withMounted } from '../render';

const schema = z.object({ name: z.string() });
/** Reads each route through the real validated API query. */
function Orders({ path }: { path: string }) {
    const [orders] = useApi(path, schema);

    return <p>{orders.name}</p>;
}

function expectPending(output: HTMLElement) {
    expect(output.querySelectorAll('main')).toHaveLength(1);
    expect(output.querySelector('nav[aria-label="Section navigation"]')).not.toBeNull();
    expect(output.querySelector('main [role="status"] [data-slot="skeleton"]')).not.toBeNull();
    expect(output.querySelector('[data-slot="spinner"]')).toBeNull();
    expect(output.textContent).toContain('Account');
}

it('keeps a pending read inside the existing shell and replaces its skeleton when data arrives', async () => {
    // Arrange
    const { promise: pending, resolve: respond } = Promise.withResolvers<Response>();
    const transport = vi.spyOn(globalThis, 'fetch').mockReturnValue(pending);
    const reportError = vi.fn<(error: unknown) => void>();
    try {
        // Act
        await withMounted(
            <ApiErrorContext value={reportError}>
                <Platform action={<button type="button">Account</button>}>
                    <ApiBoundary>
                        <Orders path="/api/orders" />
                    </ApiBoundary>
                </Platform>
            </ApiErrorContext>,
            async (output) => {
                // Assert
                expectPending(output);
                expect(reportError).not.toHaveBeenCalled();

                // Act
                await act(async () => respond(Response.json({ name: 'Orders loaded' })));

                // Assert
                await vi.waitFor(() => expect(output.querySelector('main p')?.textContent).toBe('Orders loaded'));
                expect(output.querySelectorAll('main')).toHaveLength(1);
                expect(output.querySelector('[role="status"]')).toBeNull();
                expect(output.textContent).toContain('Account');
            }
        );
    } finally {
        transport.mockRestore();
    }
});

async function navigateToHealthyOrders(output: HTMLElement) {
    const link = output.querySelector<HTMLAnchorElement>('a[href="/healthy"]');
    if (!link) throw new Error('Expected a link to healthy orders');
    await act(async () => link.click());

    // Assert
    await vi.waitFor(() => expect(output.querySelector('p')?.textContent).toBe('Healthy orders'));
    expect(output.querySelector('[role="status"] h1')).toBeNull();
}

it('resets the failed read when navigating to another page', async () => {
    // Arrange
    const errors: unknown[] = [];

    const transport = vi
        .spyOn(globalThis, 'fetch')
        .mockRejectedValue(new Error('Unexpected API request'))
        .mockResolvedValueOnce(Response.json({ detail: 'Orders unavailable' }, { status: 503 }))
        .mockResolvedValueOnce(Response.json({ name: 'Healthy orders' }));

    const caught = vi.fn<(error: unknown) => void>();
    try {
        // Act
        await withMounted(
            <ApiErrorContext
                value={(error) => {
                    errors.push(error);
                }}
            >
                <Link to="/healthy">Healthy orders</Link>
                <ApiBoundary>
                    <Routes>
                        <Route path="/failed" element={<Orders path="/api/orders/failed" />} />
                        <Route path="/healthy" element={<Orders path="/api/orders/healthy" />} />
                    </Routes>
                </ApiBoundary>
            </ApiErrorContext>,
            async (output) => {
                // Assert
                await vi.waitFor(() => expect(output.querySelector('[role="status"] h1')).not.toBeNull());
                expect(errors).toEqual([
                    expect.objectContaining({ name: 'ApiError', status: 503, message: 'Orders unavailable' })
                ]);
                expect(transport).toHaveBeenCalledTimes(1);

                // Act
                await navigateToHealthyOrders(output);
                expect(
                    transport.mock.calls.map(([input]) => (input instanceof Request ? input.url : String(input)))
                ).toEqual(['http://localhost/api/orders/failed', 'http://localhost/api/orders/healthy']);
                expect(errors).toHaveLength(1);
                expect(caught.mock.calls.map(([error]) => error)).toEqual(errors);
            },
            { path: '/failed', onCaughtError: caught }
        );
    } finally {
        transport.mockRestore();
    }
});
