// @vitest-environment happy-dom
import { act, use } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Link, MemoryRouter, Route, Routes } from 'react-router';
import { expect, it, vi } from 'vitest';

import PlatformRoot, { HydrateFallback } from '@/platform/root';
import { HydrateFallback as SolutionHydrateFallback } from '@/solution/root';

import { withMounted } from '../render';
import { user } from './render';

function expectProtectedShell(output: HTMLElement) {
    expect(output.querySelectorAll('main')).toHaveLength(1);
    expect(output.querySelector('nav[aria-label="Section navigation"]')).not.toBeNull();
    expect(output.querySelector('main [role="status"] [data-slot="skeleton"]')).not.toBeNull();
    expect(output.textContent).not.toContain('private-id');
    expect(output.textContent).not.toContain('private-solution');
    expect(output.querySelector('[data-slot="spinner"]')).toBeNull();
}

function expectSidebar(output: HTMLElement, path: string) {
    expect(output.querySelector('[data-sidebar="footer"] .size-8.rounded-full')).not.toBeNull();
    if (path.startsWith('/orgs/')) {
        expect(output.querySelector('[data-sidebar="header"] [aria-label="Loading organization"]')).not.toBeNull();
        expect(output.querySelector('[aria-label="LongLink home"]')).toBeNull();
        expect(output.querySelector('nav [data-slot="skeleton"]')).not.toBeNull();
    } else {
        expect(output.querySelector('[aria-label="LongLink home"]')).not.toBeNull();
    }
}

it.each([
    '/orgs/private-id',
    '/orgs/private-id/settings',
    '/orgs/private-id/solutions/private-solution/view',
    '/user/organizations',
    '/admin/users'
])('renders a protected hydration shell without account, query, or appearance providers at %s', (path) => {
    // Arrange
    const output = document.createElement('section');

    // Act
    output.innerHTML = renderToStaticMarkup(
        <MemoryRouter initialEntries={[path]}>
            <HydrateFallback />
        </MemoryRouter>
    );

    // Assert
    expectProtectedShell(output);
    const tiles = output.querySelector('main [role="status"] ul[aria-label="Solutions"] [data-slot="skeleton"]');
    expect(tiles !== null).toBe(path === '/orgs/private-id');
    const boxes = [...output.querySelectorAll<HTMLElement>('main [role="status"] [data-slot="box"]')];
    expect(boxes.some(({ style }) => style.maxWidth === '36rem')).toBe(path === '/orgs/private-id/settings');
    expectSidebar(output, path);
});

it.each(['/', '/login', '/auth/register', '/docs', '/solutions', '/company/public-solution'])(
    'does not impose a protected application shell on public hydration at %s',
    (path) => {
        // Arrange
        const output = document.createElement('section');

        // Act
        output.innerHTML = renderToStaticMarkup(
            <MemoryRouter initialEntries={[path]}>
                <HydrateFallback />
            </MemoryRouter>
        );

        // Assert
        expect(output.querySelector('nav[aria-label="Section navigation"]')).toBeNull();
        expect(output.querySelector('[role="status"]')).not.toBeNull();
    }
);

it('renders the SDK hydration shell before its API providers exist', () => {
    // Arrange
    const output = document.createElement('section');

    // Act
    output.innerHTML = renderToStaticMarkup(
        <MemoryRouter>
            <SolutionHydrateFallback />
        </MemoryRouter>
    );

    // Assert
    expect(output.querySelectorAll('main')).toHaveLength(1);
    expect(output.querySelector('nav[aria-label="Section navigation"]')).not.toBeNull();
    expect(output.querySelector('[aria-label="Loading solution"] [data-slot="skeleton"]')).not.toBeNull();
});

it('keeps the protected startup shell while the root outlet suspends, then replaces it without nested shells', async () => {
    // Arrange
    const { promise: ready, resolve: resume }: PromiseWithResolvers<void> = Promise.withResolvers();
    function PendingPage() {
        use(ready);
        return <main>Loaded page</main>;
    }
    const transport = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(user));

    try {
        // Act
        await withMounted(
            <Routes>
                <Route element={<PlatformRoot />}>
                    <Route path="/orgs/private-id" element={<PendingPage />} />
                </Route>
            </Routes>,
            async (output) => {
                // Assert
                expect(output.querySelectorAll('main')).toHaveLength(1);
                expect(output.querySelector('nav[aria-label="Section navigation"]')).not.toBeNull();
                expect(output.querySelector('main [role="status"] [data-slot="skeleton"]')).not.toBeNull();

                // Act
                await act(async () => resume());

                // Assert
                expect(output.querySelectorAll('main')).toHaveLength(1);
                expect(output.textContent).toBe('Loaded page');
                expect(output.querySelector('[role="status"]')).toBeNull();
            },
            { path: '/orgs/private-id' }
        );
    } finally {
        transport.mockRestore();
        localStorage.removeItem('longlink:appearance');
    }
});

it('keeps the homepage dark without fetching account data or following personal appearance updates', async () => {
    const transport = vi.spyOn(globalThis, 'fetch');

    try {
        await withMounted(
            <Routes>
                <Route element={<PlatformRoot />}>
                    <Route index element={<p>Home</p>} />
                </Route>
            </Routes>,
            async (output) => {
                expect(output.textContent).toContain('Home');
                expect(document.documentElement.dataset.theme).toBe('dark');

                await act(async () =>
                    window.dispatchEvent(
                        new StorageEvent('storage', {
                            key: 'longlink:appearance',
                            newValue: JSON.stringify({ theme: 'light' })
                        })
                    )
                );
                expect(document.documentElement.dataset.theme).toBe('dark');
                expect(transport).not.toHaveBeenCalled();
            }
        );
    } finally {
        transport.mockRestore();
    }
});

it('restores account appearance when navigating between the homepage and account routes', async () => {
    // Arrange
    const cached = localStorage.getItem('longlink:appearance');
    const transport = vi
        .spyOn(globalThis, 'fetch')
        .mockImplementation(async () => Response.json({ ...user, theme: 'light' }));

    try {
        await withMounted(
            <Routes>
                <Route element={<PlatformRoot />}>
                    <Route index element={<Link to="/account">Account</Link>} />
                    <Route path="/account" element={<Link to="/">Home</Link>} />
                </Route>
            </Routes>,
            async (output) => {
                // Act
                await act(async () => output.querySelector<HTMLAnchorElement>('a')?.click());

                // Assert
                await vi.waitFor(() => expect(document.documentElement.dataset.theme).toBe('light'));
                expect(output.textContent).toBe('Home');

                // Act
                await act(async () => output.querySelector<HTMLAnchorElement>('a')?.click());

                // Assert
                expect(document.documentElement.dataset.theme).toBe('dark');
                expect(output.textContent).toBe('Account');

                // Act
                await act(async () => output.querySelector<HTMLAnchorElement>('a')?.click());

                // Assert
                await vi.waitFor(() => expect(document.documentElement.dataset.theme).toBe('light'));
                expect(output.textContent).toBe('Home');
            }
        );
    } finally {
        transport.mockRestore();
        if (cached === null) localStorage.removeItem('longlink:appearance');
        else localStorage.setItem('longlink:appearance', cached);
    }
});
