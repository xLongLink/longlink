// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import { act } from 'react';
import { Route, Routes } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { renderStatic, withMounted } from '../../render';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import ExploreSolutions from '@/platform/routes/explore-solutions';

const banner = 'https://example.com/banner.png';
const initialSolutions = [
    {
        id: '00000000-0000-4000-8000-000000000001',
        name: 'Orders',
        description: 'Manage orders',
        status: 'running',
        public: true,
        banner,
        deployed_version: null,
        organization: { id: '00000000-0000-4000-8000-000000000003', name: 'Acme' }
    },
    {
        id: '00000000-0000-4000-8000-000000000002',
        name: 'Inventory',
        description: 'Manage inventory',
        status: 'running',
        public: true,
        banner,
        deployed_version: null,
        organization: { id: '00000000-0000-4000-8000-000000000003', name: 'Acme' }
    }
];
let solutions = initialSolutions;
let total: number | undefined;
let fail = false;
const requestedPages: string[] = [];
let reloaded: Promise<void> | undefined;

beforeEach(() => {
    solutions = initialSolutions;
    total = undefined;
    fail = false;
    reloaded = undefined;
    requestedPages.length = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        const path = new URL(request.url).pathname;
        if (path === '/api/v1/public/solutions') {
            requestedPages.push(new URL(request.url).searchParams.get('page') ?? '');
            if (fail) return Response.json({ detail: 'Unavailable' }, { status: 503 });
            return Response.json({ items: solutions, total: total ?? solutions.length });
        }

        throw new Error(`Unexpected request: ${path}`);
    });
});

afterEach(() => {
    vi.restoreAllMocks();
});

function ExplorePage() {
    const client = useQueryClient();

    return (
        <>
            <button
                type="button"
                onClick={() => {
                    reloaded = client.invalidateQueries({ queryKey: ['api'] });
                }}
            >
                Reload
            </button>
            <ExploreSolutions />
        </>
    );
}

it('prerenders the loading state without starting a browser-only API request', () => {
    // Arrange
    const fetch = vi.mocked(globalThis.fetch);

    // Act
    const output = renderStatic(<ExploreSolutions />);

    // Assert
    expect(output.querySelector('[aria-label="Loading solutions"]')).not.toBeNull();
    expect(fetch).not.toHaveBeenCalled();
});

it('isolates failures for cards sharing a banner URL and keeps the failed card navigable', async () => {
    // Arrange
    await withMounted(
        <Routes>
            <Route path="/" element={<ExploreSolutions />} />
            <Route path="/:organization/:solution" element={<p>Solution opened</p>} />
        </Routes>,
        async (output) => {
            await vi.waitFor(() => expect(output.querySelectorAll('li a > img')).toHaveLength(2));
            const images = output.querySelectorAll('li a > img');

            // Act
            await act(async () => images[0].dispatchEvent(new Event('error')));

            // Assert
            const cards = output.querySelectorAll('li');
            expect(cards[0].querySelector('a > img')).toBeNull();
            expect(cards[1].querySelector('a > img')).toBe(images[1]);
            expect(cards[0].textContent).toContain('Manage orders');
            const link = cards[0].querySelector('a');
            if (!link) throw new Error('Expected the failed banner card to remain navigable');
            expect(link.getAttribute('href')).toBe(`/${initialSolutions[0].organization.id}/${initialSolutions[0].id}`);
            await act(async () => link.click());
            expect(output.textContent).toBe('Solution opened');
        }
    );
});

it('retries a replaced banner, including a previously failed URL', async () => {
    // Arrange
    await withMounted(<ExplorePage />, async (output) => {
        await vi.waitFor(() => expect(output.querySelectorAll('li a > img')).toHaveLength(2));
        const failedImage = output.querySelector('li a > img');
        if (!failedImage) throw new Error('Expected a banner');
        await act(async () => failedImage.dispatchEvent(new Event('error')));
        const reload = output.querySelector('button');
        if (!reload) throw new Error('Expected a reload action');

        // Act
        solutions = initialSolutions.map((solution) => ({
            ...solution,
            banner: 'https://example.com/replacement.png'
        }));
        await act(async () => reload.click());

        // Assert
        await vi.waitFor(() =>
            expect(output.querySelector('li a > img')?.getAttribute('src')).toBe('https://example.com/replacement.png')
        );
        const replacement = output.querySelector('li a > img');
        if (!replacement) throw new Error('Expected a replacement banner');
        await act(async () => replacement.dispatchEvent(new Event('error')));
        solutions = initialSolutions;
        await act(async () => reload.click());
        await vi.waitFor(() => expect(output.querySelectorAll('li a > img')).toHaveLength(2));
        expect(output.querySelector('li a > img')?.getAttribute('src')).toBe(banner);
        expect(output.querySelector('li a > img')).not.toBe(failedImage);
    });
});

it('retries the same banner after its card is removed and remounted', async () => {
    // Arrange
    await withMounted(<ExplorePage />, async (output) => {
        await vi.waitFor(() => expect(output.querySelectorAll('li a > img')).toHaveLength(2));
        const failedImage = output.querySelector('li a > img');
        if (!failedImage) throw new Error('Expected a banner');
        await act(async () => failedImage.dispatchEvent(new Event('error')));
        const reload = output.querySelector('button');
        if (!reload) throw new Error('Expected a reload action');

        // Act
        solutions = initialSolutions.slice(1);
        await act(async () => reload.click());
        await vi.waitFor(() => expect(output.querySelectorAll('li')).toHaveLength(1));
        solutions = initialSolutions;
        await act(async () => reload.click());

        // Assert
        await vi.waitFor(() => expect(output.querySelectorAll('li a > img')).toHaveLength(2));
        expect(output.querySelector('li a > img')?.getAttribute('src')).toBe(banner);
        expect(output.querySelector('li a > img')).not.toBe(failedImage);
    });
});

it('recovers an initial failure through Retry', async () => {
    // Arrange
    fail = true;
    await withMounted(<ExploreSolutions />, async (output) => {
        await vi.waitFor(() => expect(output.textContent).toContain('Unable to load solutions'));
        const retry = output.querySelector<HTMLButtonElement>('button');
        if (!retry) throw new Error('Expected Retry');

        // Act
        fail = false;
        await act(async () => retry.click());

        // Assert
        await vi.waitFor(() => expect(output.querySelectorAll('li a')).toHaveLength(2));
        expect(output.textContent).not.toContain('Unable to load solutions');
        expect(requestedPages).toEqual(['1', '1']);
    });
});

it('returns from an empty later page to the first page and refreshes an empty first page', async () => {
    // Arrange
    total = 26;
    await withMounted(<ExplorePage />, async (output) => {
        await vi.waitFor(() => expect(output.querySelector('[aria-label="Go to page 2"]')).not.toBeNull());
        const next = output.querySelector<HTMLButtonElement>('[aria-label="Go to page 2"]');
        if (!next) throw new Error('Expected page 2');

        // Act
        solutions = [];
        total = 0;
        await act(async () => next.click());
        await vi.waitFor(() => expect(output.textContent).toContain('First page'));
        const first = Array.from(output.querySelectorAll('button')).find(
            (button) => button.textContent === 'First page'
        );
        if (!first) throw new Error('Expected first page recovery');
        solutions = initialSolutions;
        await act(async () => first.click());
        await act(async () => {
            await vi.waitFor(() => expect(requestedPages).toEqual(['1', '2', '1']));
            await vi.waitFor(() => expect(output.querySelectorAll('li a')).toHaveLength(2));
        });
        const reload = output.querySelector<HTMLButtonElement>('button');
        if (!reload) throw new Error('Expected reload');
        solutions = [];
        await act(async () => {
            reload.click();
            await reloaded;
        });
        await vi.waitFor(() => expect(output.textContent).toContain('Refresh'));
        const refresh = Array.from(output.querySelectorAll('button')).find(
            (button) => button.textContent === 'Refresh'
        );
        if (!refresh) throw new Error('Expected refresh');
        solutions = initialSolutions;
        await act(async () => refresh.click());

        // Assert
        await vi.waitFor(() => expect(output.querySelectorAll('li a')).toHaveLength(2));
        expect(requestedPages).toEqual(['1', '2', '1', '1', '1']);
    });
});

it('retains cached cards when a background refresh fails', async () => {
    // Arrange
    await withMounted(<ExplorePage />, async (output) => {
        await vi.waitFor(() => expect(output.querySelectorAll('li a')).toHaveLength(2));
        const reload = output.querySelector<HTMLButtonElement>('button');
        if (!reload) throw new Error('Expected reload');

        // Act
        fail = true;
        await act(async () => {
            reload.click();
            await reloaded;
        });

        // Assert
        expect(output.querySelectorAll('li a')).toHaveLength(2);
        expect(output.textContent).not.toContain('Unable to load solutions');
        fail = false;
        solutions = initialSolutions.slice(1);
        await act(async () => reload.click());

        await vi.waitFor(() => expect(output.querySelectorAll('li a')).toHaveLength(1));
        expect(output.textContent).toContain('Inventory');
    });
});
