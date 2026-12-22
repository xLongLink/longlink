// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import { useQueryClient } from '@tanstack/react-query';
import { act } from 'react';
import { Route, Routes } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import ExploreSolutions from '@/platform/routes/explore-solutions';

import { withMounted } from '../../render';

const banner = 'https://example.com/banner.png';
const bannerSelector = `img[src="${banner}"]`;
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

beforeEach(() => {
    solutions = initialSolutions;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        const path = new URL(request.url).pathname;
        if (path === '/api/v1/public/solutions') {
            return Response.json({ items: solutions, total: solutions.length });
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
                    void client.invalidateQueries({ queryKey: ['api'] });
                }}
            >
                Reload
            </button>
            <ExploreSolutions />
        </>
    );
}

async function failFirstBanner(output: HTMLElement) {
    await vi.waitFor(() => expect(output.querySelectorAll(bannerSelector)).toHaveLength(2));
    const images = output.querySelectorAll(bannerSelector);

    // Act
    await act(async () => images[0].dispatchEvent(new Event('error')));
    return images;
}

async function failedBanner(output: HTMLElement) {
    const [failedImage] = await failFirstBanner(output);
    const reload = output.querySelector('button');
    if (!reload) throw new Error('Expected a reload action');
    return { failedImage, reload };
}

async function failReplacement(output: HTMLElement) {
    const replacementSelector = 'li:first-child img[src="https://example.com/replacement.png"]';
    await vi.waitFor(() => expect(output.querySelector(replacementSelector)).not.toBeNull());
    const replacement = output.querySelector(replacementSelector);
    if (!replacement) throw new Error('Expected a replacement banner');
    await act(async () => replacement.dispatchEvent(new Event('error')));
}

it('isolates failures for cards sharing a banner URL and keeps the failed card navigable', async () => {
    // Arrange
    await withMounted(
        <Routes>
            <Route path="/" element={<ExploreSolutions />} />
            <Route path="/:organization/:solution" element={<p>Solution opened</p>} />
        </Routes>,
        async (output) => {
            const images = await failFirstBanner(output);

            // Assert
            const cards = output.querySelectorAll('li');
            expect(cards[0].querySelector(bannerSelector)).toBeNull();
            expect(cards[0].querySelector('[role="status"]')).toBeNull();
            expect(cards[1].querySelector(bannerSelector)).toBe(images[1]);
            expect(cards[0].textContent).toContain('Manage orders');
            const link = cards[0].querySelector<HTMLAnchorElement>('a[aria-label="Orders"]');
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
        const { failedImage, reload } = await failedBanner(output);

        // Act
        solutions = initialSolutions.map((solution) => ({
            ...solution,
            banner: 'https://example.com/replacement.png'
        }));
        await act(async () => reload.click());

        // Assert
        await failReplacement(output);

        solutions = initialSolutions;
        await act(async () => reload.click());
        await vi.waitFor(() => expect(output.querySelectorAll(bannerSelector)).toHaveLength(2));
        expect(output.querySelector(bannerSelector)).not.toBe(failedImage);
    });
});

it('retries the same banner after its card is removed and remounted', async () => {
    // Arrange
    await withMounted(<ExplorePage />, async (output) => {
        const { failedImage, reload } = await failedBanner(output);

        // Act
        solutions = initialSolutions.slice(1);
        await act(async () => reload.click());
        await vi.waitFor(() => expect(output.querySelectorAll('li')).toHaveLength(1));
        solutions = initialSolutions;
        await act(async () => reload.click());

        // Assert
        await vi.waitFor(() => expect(output.querySelectorAll(bannerSelector)).toHaveLength(2));
        expect(output.querySelector(bannerSelector)).not.toBe(failedImage);
    });
});
