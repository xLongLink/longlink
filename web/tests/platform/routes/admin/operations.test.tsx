// @vitest-environment happy-dom
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import { expect, it } from 'vitest';

import { ApiBoundary, ApiProvider } from '@/components/api';
import { zOperationResponse } from '@/lib/generated/platform-api-v1/zod.gen';
import Page from '@/platform/routes/admin/operations';

import { mockFetch } from '../../../http';
import { waitForRender, withMounted } from '../../../render';
import { TestAccountProvider } from '../../render';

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

function scheduled(id: number, name: string | null) {
    return {
        ...operation,
        id: `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`,
        resource_name: name,
        status: 'scheduled',
        failed: null,
        finished_at: null
    };
}

async function withOperations(check: (output: HTMLElement) => Promise<void>) {
    await withMounted(
        <ApiProvider platformSession>
            <ApiBoundary>
                <TestAccountProvider>
                    <Page />
                </TestAccountProvider>
            </ApiBoundary>
        </ApiProvider>,
        check,
        { path: '/admin/operations' }
    );
}

async function nextPage(output: HTMLElement, user: ReturnType<typeof userEvent.setup>) {
    const next = [...output.querySelectorAll('button')].find((button) => button.textContent === 'Go to next page');
    if (!next) throw new Error('Expected operations pagination');
    await act(async () => user.click(next));
}

it('advances again while the previous result page is still loading', async () => {
    // Arrange
    const user = userEvent.setup();
    const requests: number[] = [];
    const second = Promise.withResolvers<Response>();
    const result = (page: number) =>
        Response.json({ items: [scheduled(page, page === 1 ? null : `Result page ${page}`)], total: 75 });
    using transport = mockFetch((request, path) => {
        if (path !== '/api/v1/operations') throw new Error(`Unexpected request: ${path}`);
        const page = Number(new URL(request.url).searchParams.get('page'));
        requests.push(page);
        return page === 2 ? second.promise : result(page);
    });

    await withOperations(async (output) => {
        try {
            await waitForRender(() => expect(output.textContent).toContain('Resource unavailable'));
            // Act
            await nextPage(output, user);
            expect(requests).toContain(2);
            expect(output.textContent).toContain('Resource unavailable');
            expect(output.querySelector('main button[aria-current="page"]')?.textContent).toBe('2');
            await nextPage(output, user);
            await waitForRender(() => expect(output.textContent).toContain('Result page 3'));
        } finally {
            await act(async () => second.resolve(result(2)));
        }

        // Assert
        expect(requests).toContain(3);
        expect(output.textContent).toContain('Result page 3');
        expect(output.textContent).not.toContain('Result page 2');
    });
});

it('opens failed operation metadata with its failure reason and creation and completion timestamps', async () => {
    // Arrange
    const user = userEvent.setup();
    const items = [
        ...Array.from({ length: 24 }, (_, index) => scheduled(index + 10, `Deployment ${index + 1}`)),
        operation
    ];
    const requests: URL[] = [];
    using transport = mockFetch((request) => {
        requests.push(new URL(request.url));
        return Response.json({ items, total: 50 });
    });

    await withOperations(async (output) => {
        await waitForRender(() => expect(output.querySelector('tbody')?.textContent).toContain('Orders'));
        const row = [...output.querySelectorAll('tbody tr')].find((item) => item.textContent?.includes('Orders'));
        const metadata = row?.querySelector('button[aria-label="Metadata"]');
        if (!metadata) throw new Error('Expected metadata action');

        // Act
        await act(async () => user.click(metadata));

        // Assert
        const dialog = document.querySelector('[role="dialog"]');
        if (!dialog) throw new Error('Expected operation metadata dialog');
        expect(dialog.textContent).toContain(operation.id);
        expect(dialog.textContent).toContain('Deployment unavailable');
        expect(dialog.querySelector('[data-slot="badge"]')?.textContent).toBe('failed');
        expect([...dialog.querySelectorAll('time')].map((time) => time.dateTime)).toEqual([
            '2026-10-16T12:00:00.000Z',
            '2026-10-16T12:01:00.000Z'
        ]);
        expect(row?.querySelector('time')?.getAttribute('datetime')).toBe('2026-10-16T12:01:00.000Z');
        expect(requests[0]?.searchParams.get('page')).toBe('1');
        expect(requests[0]?.searchParams.get('page_size')).toBe('25');
    });
});

it('resets pagination when searching and restores unfiltered results and input focus when cleared', async () => {
    // Arrange
    const user = userEvent.setup();
    const requests: { page: number; search: string }[] = [];
    using transport = mockFetch((request, path) => {
        if (path !== '/api/v1/operations') throw new Error(`Unexpected request: ${path}`);
        const { searchParams } = new URL(request.url);
        const page = Number(searchParams.get('page'));
        const search = searchParams.get('search') ?? '';
        requests.push({ page, search });
        return Response.json({
            items: [scheduled(page, search ? 'Matching deployment' : `Unfiltered page ${page}`)],
            total: search ? 1 : 50
        });
    });

    await withOperations(async (output) => {
        await waitForRender(() => expect(output.textContent).toContain('Unfiltered page 1'));
        await nextPage(output, user);
        await waitForRender(() => expect(output.textContent).toContain('Unfiltered page 2'));
        const input = output.querySelector<HTMLInputElement>('input[aria-label="Search operations"]');
        if (!input) throw new Error('Expected labeled search');

        // Act
        await act(async () => user.type(input, '  deploy & audit  '));
        await waitForRender(() => expect(output.textContent).toContain('Matching deployment'));

        // Assert
        expect(input.value).toBe('  deploy & audit  ');
        expect(requests.at(-1)).toEqual({ page: 1, search: 'deploy & audit' });
        expect(requests.some((request) => request.page !== 1 && request.search !== '')).toBe(false);

        // Act
        const clear = output.querySelector('[aria-label="Clear Search operations"]');
        if (!clear) throw new Error('Expected search clear action');
        await act(async () => user.click(clear));

        // Assert
        await waitForRender(() => expect(output.textContent).toContain('Unfiltered page 1'));
        expect(input.value).toBe('');
        expect(document.activeElement).toBe(input);
        expect(output.textContent).not.toContain('Matching deployment');
        expect(output.querySelector('[aria-label="Clear Search operations"]')).toBeNull();
    });
});
