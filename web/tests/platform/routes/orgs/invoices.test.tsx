// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import { QueryClient } from '@tanstack/react-query';
import { mockFetch } from '@web/tests/http';
import { mountRoot, providers, waitForRender } from '@web/tests/render';
import { act } from 'react';
import { expect, it, vi } from 'vitest';

import { ApiErrorContext } from '@/lib/errors';
import Invoices from '@/platform/routes/orgs/invoices';

const invoice = {
    id: 'in_acme',
    total: 1200,
    number: 'ACME-001',
    status: 'paid',
    currency: 'usd',
    created_at: '2026-10-01T00:00:00Z',
    has_pdf: true,
    hosted_invoice_url: 'https://example.com/invoices/acme'
};

const base = '/api/v1/organizations/acme';

async function withInvoices(
    respond: Parameters<typeof mockFetch>[0],
    check: (output: HTMLElement, render: (canManage: boolean) => Promise<void>, errors: unknown[]) => Promise<void>
) {
    using transport = mockFetch(respond);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    const errors: unknown[] = [];

    try {
        await using root = mountRoot({ onCaughtError: vi.fn<() => void>() });
        async function render(canManage: boolean) {
            await root.render(
                providers(
                    <ApiErrorContext value={(error) => errors.push(error)}>
                        <Invoices base={base} canManage={canManage} />
                    </ApiErrorContext>,
                    client
                )
            );
        }
        await check(root.output, render, errors);
    } finally {
        client.clear();
    }
}

async function expectInvoice(output: HTMLElement) {
    // Assert
    await waitForRender(() => expect(output.querySelector('table')?.textContent).toContain('ACME-001'));
    expect(output.querySelector('a[href="https://example.com/invoices/acme"]')?.textContent).toContain('ACME-001');
    expect(
        output.querySelector('a[href$="/api/v1/organizations/acme/invoices/in_acme/pdf"]')?.getAttribute('target')
    ).toBe('_blank');
}

function expectHidden(output: HTMLElement) {
    expect(output.querySelector('table')).toBeNull();
    expect(output.querySelector('a[href="https://example.com/invoices/acme"]')).toBeNull();
    expect(output.querySelector('a[href$="/api/v1/organizations/acme/invoices/in_acme/pdf"]')).toBeNull();
}

async function retryInvoices(output: HTMLElement) {
    // Act
    const retry = output.querySelector('button');
    expect(retry?.textContent).toBe('Retry');
    await act(async () => retry?.click());

    // Assert
    await waitForRender(() => expect(output.querySelector('table')?.textContent).toContain('ACME-001'));
    expect(output.querySelector('button')).toBeNull();
}

it('loads private invoices only with owner access and hides them when access is revoked', async () => {
    // Arrange
    const requests: string[] = [];

    const { promise: pending, resolve: release }: PromiseWithResolvers<void> = Promise.withResolvers();

    try {
        await withInvoices(
            async (request, path) => {
                requests.push(`${request.method} ${path}`);
                await pending;

                return Response.json([invoice]);
            },
            async (output, render) => {
                // Act
                await render(false);

                // Assert
                expect(output.querySelector('table')).toBeNull();
                expect(requests).toEqual([]);

                // Act
                await render(true);
                await vi.waitFor(() => expect(requests).toEqual(['GET /api/v1/organizations/acme/invoices']));

                // Assert
                expect(output.querySelector('table')).toBeNull();

                // Act
                release();

                await expectInvoice(output);

                // Act
                await render(false);

                // Assert
                expectHidden(output);
            }
        );
        expect(requests).toHaveLength(1);
    } finally {
        release();
    }
});

it('keeps a failed invoice read inside the section and retries it successfully', async () => {
    // Arrange
    const requests: string[] = [];

    await withInvoices(
        (request, path) => {
            requests.push(`${request.method} ${path}`);
            const failed = requests.length === 1;

            return Response.json(failed ? { detail: 'Invoice provider unavailable' } : [invoice], {
                status: failed ? 503 : 200
            });
        },
        async (output, render, errors) => {
            // Act
            await render(true);

            // Assert
            await waitForRender(() => expect(output.textContent).toContain('Unable to load this page.'));
            expect(output.querySelector('h2')).not.toBeNull();
            expect(output.querySelector('table')).toBeNull();
            expect(requests).toEqual(['GET /api/v1/organizations/acme/invoices']);
            expect(errors).toEqual([
                expect.objectContaining({ name: 'ApiError', status: 503, message: 'Invoice provider unavailable' })
            ]);

            await retryInvoices(output);

            expect(requests).toEqual([
                'GET /api/v1/organizations/acme/invoices',
                'GET /api/v1/organizations/acme/invoices'
            ]);
        }
    );
});

it('displays invoice minor units with each currency’s precision and keeps UTC issue dates', async () => {
    // Arrange
    const invoices = [
        { ...invoice, id: 'usd', currency: 'usd', total: 1234 },
        { ...invoice, id: 'jpy', currency: 'jpy', total: 1234 },
        { ...invoice, id: 'kwd', currency: 'kwd', total: 1234 }
    ];

    await withInvoices(
        () => Response.json(invoices),
        async (output, render) => {
            // Act
            await render(true);

            // Assert
            await waitForRender(() => expect(output.querySelectorAll('[data-slot="currency"]')).toHaveLength(3));
            const amounts = Array.from(
                output.querySelectorAll('[data-slot="currency"]'),
                (amount) => amount.textContent
            );
            expect(amounts).toEqual([
                new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' }).format(12.34),
                new Intl.NumberFormat(undefined, { style: 'currency', currency: 'JPY' }).format(1234),
                new Intl.NumberFormat(undefined, { style: 'currency', currency: 'KWD' }).format(1.234)
            ]);
            const dates = Array.from(output.querySelectorAll('time'), (date) => ({
                value: date.dateTime,
                text: date.textContent
            }));
            expect(dates).toHaveLength(3);
            for (const date of dates) {
                expect(date.value).toBe('2026-10-01T00:00:00.000Z');
                expect(date.text).toBe('Oct 1, 2026');
            }
        }
    );
});
