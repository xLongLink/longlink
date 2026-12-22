// @vitest-environment happy-dom
import { QueryClient } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import * as React from 'react';
import { expect, it, vi } from 'vitest';
import { z } from 'zod';

import { RequestContext } from '@/views/capabilities';
import { compileView } from '@/views/compiler';

import analyticsFixture from '../../../../sdk/python/longlink/.static/new/src/assets/analytics.json';
import geographyFixture from '../../../../sdk/python/longlink/.static/new/src/assets/world.json';
import source from '../../../../sdk/python/longlink/.static/new/src/views/list.jsx?raw';
import modelSource from '../../../../sdk/python/longlink/.static/new/src/views/models.jsx?raw';
import { withMounted } from '../../render';

const List = await compileView(source);

type User = ReturnType<typeof userEvent.setup>;

function fileSearch(output: HTMLElement) {
    const search = output.querySelector<HTMLInputElement>('input[aria-label="Search files"]');

    if (!search) throw new Error('Expected file search');
    return search;
}

async function clearEmptySearch(output: HTMLElement, user: User, search: HTMLInputElement) {
    const clear = [...output.querySelectorAll('button')].find((button) => button.textContent === 'Clear search');

    if (!clear) throw new Error('Expected empty-state recovery');

    await act(async () => user.click(clear));
    expect(search.value).toBe('');
    expect(output.querySelector('tbody')?.textContent).toContain('example.png');
    expect(output.querySelector('tbody')?.textContent).toContain('garden.jpg');
    expect(output.querySelector('tbody')?.textContent).not.toContain('No files found');
    expect(output.querySelector('tbody tr')?.textContent).toContain('example.gif');
}

async function sortByFile(output: HTMLElement, user: User, search: HTMLInputElement) {
    const sort = [...output.querySelectorAll('thead button')].find((button) => button.textContent === 'File');

    if (!sort) throw new Error('Expected file sorting');

    await act(async () => user.click(sort));
    expect(output.querySelector('tbody tr')?.textContent).toContain('garden.jpg');
    await act(async () => user.type(search, 'example'));
    expect(output.querySelector('tbody tr')?.textContent).toContain('example.yaml');
}

function expectSingleFile(output: HTMLElement, filename: string) {
    expect(output.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(output.querySelector('tbody [aria-haspopup="dialog"]')?.textContent).toContain(filename);
}

it('normalizes file searches, restores empty results, and preserves sorting while filtering', async () => {
    const user = userEvent.setup();

    await withMounted(<List params={{}} />, async (output) => {
        const search = fileSearch(output);
        await act(async () => user.type(search, '  PNG  '));
        expectSingleFile(output, 'example.png');
        expect(output.querySelector('tbody')?.textContent).not.toContain('garden.jpg');

        await act(async () => user.clear(search));
        await act(async () => user.type(search, 'missing-file'));
        expect(output.querySelector('tbody')?.textContent).toContain('No files found');
        expect(output.querySelector('tbody [aria-haspopup="dialog"]')).toBeNull();

        await clearEmptySearch(output, user, search);
        await sortByFile(output, user, search);
    });
});

async function showFiveRows(output: HTMLElement, user: User) {
    const size = output.querySelector<HTMLButtonElement>('[aria-label="Rows per page"]');

    if (!size) throw new Error('Expected page size control');

    await act(async () => user.click(size));

    const five = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
        (option) => option.textContent === '5'
    );

    if (!five) throw new Error('Expected five-row page option');

    await act(async () => user.click(five));
}

async function nextPage(output: HTMLElement, user: User) {
    const secondPage = output.querySelector<HTMLButtonElement>('button[aria-label="Go to page 2"]');

    if (!secondPage) throw new Error('Expected second file page');

    await act(async () => user.click(secondPage));
    expect(
        output.querySelector('[aria-label="Go to page 2"]')?.getAttribute('aria-current'),
        output.querySelector('[data-slot="data-grid-pagination"]')?.textContent
    ).toBe('page');
    expect(output.querySelector('tbody')?.textContent).not.toContain('example.gif');
}

it('returns to the first page when a search narrows results from a later file page', async () => {
    const user = userEvent.setup();

    await withMounted(<List params={{}} />, async (output) => {
        await showFiveRows(output, user);
        await nextPage(output, user);
        const search = fileSearch(output);
        await act(async () => user.type(search, '.gif'));
        expectSingleFile(output, 'example.gif');
        expect(output.querySelector('[data-slot="data-grid-pagination"]')?.textContent).toContain('1 - 1 of 1');

        await act(async () => user.clear(search));
        expect(output.querySelector('[aria-label="Go to page 1"]')?.getAttribute('aria-current')).toBe('page');
        expect(output.querySelector('tbody')?.textContent).toContain('example.gif');
        expect(output.querySelectorAll('tbody tr')).toHaveLength(5);
    });
});

async function findAttachment(output: HTMLElement, user: User, filename: string) {
    const search = fileSearch(output);
    await act(async () => user.clear(search));
    await act(async () => user.type(search, filename));
    const attachment = output.querySelector<HTMLButtonElement>('tbody [aria-haspopup="dialog"]');

    if (!attachment) throw new Error(`Expected attachment for ${filename}`);

    expect(attachment.textContent).toContain(filename);
    return attachment;
}

it('wires filtered file rows to scoped previews with their own asset path and title without eager loading', async () => {
    const user = userEvent.setup();
    const request = vi.fn(async (_path: string, _options?: { binary?: boolean }) => new Blob(['sample']));

    await withMounted(
        <RequestContext value={request}>
            <List params={{}} />
        </RequestContext>,
        async (output) => {
            expect(request).not.toHaveBeenCalled();
            for (const filename of ['garden.jpg', 'example.pdf', 'example.tsx']) {
                const attachment = await findAttachment(output, user, filename);
                const calls = request.mock.calls.length;
                await act(async () => user.click(attachment));
                expect(request).toHaveBeenCalledTimes(calls + 1);
                expect(request).toHaveBeenLastCalledWith(`/assets/${filename}`, { binary: true });
                expect(document.querySelector('[role="dialog"]')?.textContent).toContain(filename);
                await act(async () => user.keyboard('{Escape}'));
            }
        }
    );
});

function chartDimensions() {
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function chartWidth(
        this: HTMLElement
    ) {
        return this.classList.contains('recharts-responsive-container') ? 1040 : 0;
    });
    const height = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function chartHeight(
        this: HTMLElement
    ) {
        return this.classList.contains('recharts-responsive-container') ? 320 : 0;
    });
    return {
        restore() {
            width.mockRestore();
            height.mockRestore();
        }
    };
}

async function loadUsage(output: HTMLElement) {
    await act(async () => {
        await import('@/views/charts');
    });
    await vi.waitFor(() => expect(output.querySelector('[role="group"][aria-label="Usage period"]')).not.toBeNull());
    const usageCard = output
        .querySelector('[data-slot="card-header"] [role="group"][aria-label="Usage period"]')
        ?.closest('[data-slot="card"]');

    if (!usageCard) throw new Error('Expected model usage card');

    await vi.waitFor(() => {
        expect(usageCard.querySelector('[data-slot="chart"]')?.textContent).toContain('10-01');
        expect(usageCard.querySelector('[data-slot="chart-legend"]')?.textContent).toContain('Claude3M');
    });
    return usageCard;
}

async function showWeek(usageCard: Element, user: User) {
    const option = [...usageCard.querySelectorAll<HTMLButtonElement>('button')].find(
        (item) => item.textContent === 'Last 7 days'
    );

    if (!option) throw new Error('Expected seven-day control');

    await act(async () => user.click(option));
    expect(option.getAttribute('aria-pressed')).toBe('true');
    await vi.waitFor(() => expect(usageCard.querySelector('[data-slot="chart"]')?.textContent).toContain('10-24'));
    expect(usageCard.querySelector('[data-slot="chart"]')?.textContent).not.toContain('10-01');
    return option;
}

async function restoreMonth(usageCard: Element, user: User, option: HTMLButtonElement) {
    option.focus();
    await act(async () => user.keyboard('{Tab}{Enter}'));
    expect(usageCard.querySelector('button[aria-pressed="true"]')?.textContent).toBe('Last 30 days');
    await vi.waitFor(() => expect(usageCard.querySelector('[data-slot="chart"]')?.textContent).toContain('10-01'));
}

it('switches the shipped usage period with keyboard controls and clears stale readouts when data is empty', async () => {
    const user = userEvent.setup();

    const data = Array.from({ length: 30 }, (_value, index) => ({
        date: `2026-10-${String(index + 1).padStart(2, '0')}`,
        claude: (index + 1) * 100_000,
        gpt: (index + 1) * 80_000,
        gemini: (index + 1) * 60_000
    }));
    const analytics = { ...analyticsFixture, usage: data };
    const Models = await compileView(modelSource);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });

    const dimensions = chartDimensions();
    try {
        await withMounted(
            <RequestContext
                value={async (path) => {
                    if (path === '/assets/analytics.json') return z.json().parse(analytics);
                    if (path === '/assets/world.json') return z.json().parse(geographyFixture);
                    throw new Error(`Unexpected request: ${path}`);
                }}
            >
                <React.Suspense>
                    <Models params={{}} />
                </React.Suspense>
            </RequestContext>,
            async (output) => {
                const usageCard = await loadUsage(output);
                const option = await showWeek(usageCard, user);
                await restoreMonth(usageCard, user, option);
                analytics.usage = [];
                await act(async () => client.invalidateQueries({ queryKey: ['api', '/assets/analytics.json'] }));
                await act(async () => user.click(option));
                expect(usageCard.querySelector('[role="status"]')?.textContent).toBe('No data');
                expect(usageCard.querySelector('[data-slot="chart-legend"]')?.textContent).toBe('Claude—GPT—Gemini—');
            },
            { client }
        );
    } finally {
        dimensions.restore();
    }
});
