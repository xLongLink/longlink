// @vitest-environment happy-dom
import userEvent from '@testing-library/user-event';
import { act, Suspense } from 'react';
import { ErrorBoundary } from 'react-error-boundary';
import { expect, it, vi } from 'vitest';

import { ApiBoundary, ApiProvider } from '@/components/api';
import { zOperationResponse } from '@/lib/generated/platform-api-v1/zod.gen';
import Page from '@/platform/routes/admin/operations';

import { withMounted } from '../../../render';
import { TestAccountProvider } from '../../render';

function result(page: number) {
    return {
        items: [
            {
                id: `00000000-0000-4000-8000-00000000000${page}`,
                kind: 'solution.deploy',
                target_id: '00000000-0000-4000-8000-000000000004',
                resource_name: page === 1 ? null : `Result page ${page}`,
                status: 'scheduled',
                failed: null,
                created_at: '2026-10-16T12:00:00Z',
                finished_at: null
            }
        ],
        total: 75
    };
}

async function nextPage(output: HTMLElement, user: ReturnType<typeof userEvent.setup>) {
    await vi.waitFor(() => expect(output.textContent).toContain('Resource unavailable'));
    const next = [...output.querySelectorAll('button')].find((button) => button.textContent === 'Go to next page');

    if (!next) throw new Error('Expected operations pagination');
    await act(async () => user.click(next));
    return next;
}

function operationHistory() {
    const operation = zOperationResponse.parse({
        id: '00000000-0000-4000-8000-000000000003',
        kind: 'solution.deploy',
        target_id: '00000000-0000-4000-8000-000000000004',
        resource_name: 'Orders',
        status: 'failed',
        failed: 'Deployment unavailable',
        created_at: '2026-10-16T12:00:00Z',
        finished_at: '2026-10-16T12:01:00Z'
    });
    const operations = [
        ...Array.from({ length: 24 }, (_value, index) => ({
            ...operation,
            id: `00000000-0000-4000-8000-${String(index + 10).padStart(12, '0')}`,
            resource_name: `Deployment ${index + 1}`,
            status: 'scheduled',
            failed: null,
            finished_at: null
        })),
        operation
    ];
    const transport = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ items: operations, total: 50 }));
    return { operation, transport };
}

async function openMetadata(output: HTMLElement, actor: ReturnType<typeof userEvent.setup>) {
    await vi.waitFor(() => expect(output.querySelector('tbody')?.textContent).toContain('Orders'));
    const row = [...output.querySelectorAll('tbody tr')].find((candidate) => candidate.textContent?.includes('Orders'));
    const metadata = row?.querySelector('button[aria-label="Metadata"]');

    if (!metadata) throw new Error('Expected metadata action');

    // Act
    await act(async () => actor.click(metadata));
    return row;
}

function expectMetadata(operation: ReturnType<typeof operationHistory>['operation']) {
    const dialog = document.querySelector('[role="dialog"]');
    if (!dialog) throw new Error('Expected operation metadata dialog');
    expect(dialog.textContent).toContain(operation.id);
    expect(dialog.textContent).toContain('Deployment unavailable');
    expect(dialog.querySelector('[data-slot="badge"]')?.textContent).toBe('failed');
    expect([...dialog.querySelectorAll('time')].map((time) => time.dateTime)).toEqual([
        '2026-10-16T12:00:00.000Z',
        '2026-10-16T12:01:00.000Z'
    ]);
}

function searchTransport() {
    const requests: { page: number; search: string }[] = [];

    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        const url = new URL(request.url);

        if (url.pathname !== '/api/v1/operations') throw new Error(`Unexpected request: ${url.pathname}`);
        const page = Number(url.searchParams.get('page'));
        const search = url.searchParams.get('search') ?? '';
        requests.push({ page, search });

        return Response.json({
            items: [
                {
                    id: '00000000-0000-4000-8000-000000000003',
                    kind: 'solution.deploy',
                    target_id: '00000000-0000-4000-8000-000000000004',
                    resource_name: search ? 'Matching deployment' : `Unfiltered page ${page}`,
                    status: 'completed',
                    failed: null,
                    created_at: '2026-10-16T12:00:00Z',
                    finished_at: '2026-10-16T12:01:00Z'
                }
            ],
            total: search ? 1 : 50
        });
    });
    return { requests, transport };
}

async function searchOperations(output: HTMLElement, user: ReturnType<typeof userEvent.setup>) {
    await vi.waitFor(() => expect(output.textContent).toContain('Unfiltered page 1'));
    const next = [...output.querySelectorAll('button')].find((button) => button.textContent === 'Go to next page');

    const input = output.querySelector<HTMLInputElement>('input[aria-label="Search operations"]');

    if (!next || !input) throw new Error('Expected labeled search and pagination');
    await act(async () => user.click(next));
    await vi.waitFor(() => expect(output.textContent).toContain('Unfiltered page 2'));
    await act(async () => user.type(input, '  deploy & audit  '));
    await vi.waitFor(() => expect(output.textContent).toContain('Matching deployment'));
    expect(input.value).toBe('  deploy & audit  ');
    return input;
}

async function clearSearch(output: HTMLElement, user: ReturnType<typeof userEvent.setup>, input: HTMLInputElement) {
    const clear = output.querySelector<HTMLButtonElement>('[aria-label="Clear Search operations"]');

    if (!clear) throw new Error('Expected search clear action');
    await act(async () => user.click(clear));
    await vi.waitFor(() => expect(output.textContent).toContain('Unfiltered page 1'));
    expect(input.value).toBe('');
    expect(document.activeElement).toBe(input);
    expect(output.textContent).not.toContain('Matching deployment');
    expect(output.querySelector('[aria-label="Clear Search operations"]')).toBeNull();
}

it('advances again while the previous result page is still loading', async () => {
    const user = userEvent.setup();
    const requests: number[] = [];

    const { promise: second, resolve: finishSecond } = Promise.withResolvers<Response>();

    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        const url = new URL(request.url);

        if (url.pathname !== '/api/v1/operations') throw new Error(`Unexpected request: ${url.pathname}`);
        const page = Number(url.searchParams.get('page'));
        requests.push(page);

        return page === 2 ? second : Response.json(result(page));
    });

    try {
        await withMounted(
            <Suspense fallback="Loading operations">
                <TestAccountProvider>
                    <ErrorBoundary fallback="Failed to load operations">
                        <Page />
                    </ErrorBoundary>
                </TestAccountProvider>
            </Suspense>,
            async (output) => {
                const next = await nextPage(output, user);

                expect(requests).toContain(2);
                expect(output.textContent).toContain('Resource unavailable');
                expect(output.querySelector('main button[aria-current="page"]')?.textContent).toBe('2');
                await act(async () => user.click(next));
                await vi.waitFor(() => expect(output.textContent).toContain('Result page 3'));
                expect(requests).toContain(3);
                await act(async () => {
                    finishSecond(Response.json(result(2)));
                    await second;
                });
                expect(output.textContent).toContain('Result page 3');
                expect(output.textContent).not.toContain('Result page 2');
            }
        );
    } finally {
        finishSecond(Response.json(result(2)));
        transport.mockRestore();
    }
});

it('opens failed operation metadata with its failure reason and creation and completion timestamps', async () => {
    // Arrange
    const actor = userEvent.setup();
    const { operation, transport } = operationHistory();

    try {
        await withMounted(
            <ApiProvider platformSession>
                <ApiBoundary>
                    <TestAccountProvider>
                        <Page />
                    </TestAccountProvider>
                </ApiBoundary>
            </ApiProvider>,
            async (output) => {
                const row = await openMetadata(output, actor);

                // Assert
                expectMetadata(operation);

                expect(row?.querySelector('time')?.getAttribute('datetime')).toBe('2026-10-16T12:01:00.000Z');
                const [[request]] = transport.mock.calls;
                const url = new URL(request instanceof Request ? request.url : String(request), location.origin);
                expect(url.searchParams.get('page')).toBe('1');
                expect(url.searchParams.get('page_size')).toBe('25');
            },
            { path: '/admin/operations' }
        );
    } finally {
        transport.mockRestore();
    }
});

it('resets pagination when searching and restores unfiltered results and input focus when cleared', async () => {
    const user = userEvent.setup();
    const { requests, transport } = searchTransport();

    try {
        await withMounted(
            <Suspense fallback="Loading operations">
                <TestAccountProvider>
                    <ErrorBoundary fallback="Failed to load operations">
                        <Page />
                    </ErrorBoundary>
                </TestAccountProvider>
            </Suspense>,
            async (output) => {
                const input = await searchOperations(output, user);

                expect(requests.at(-1)).toEqual({ page: 1, search: 'deploy & audit' });
                expect(requests.some((request) => request.page !== 1 && request.search !== '')).toBe(false);
                await clearSearch(output, user, input);
            }
        );
    } finally {
        transport.mockRestore();
    }
});
