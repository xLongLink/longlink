// @vitest-environment happy-dom
// @vitest-environment-options {"settings":{"navigation":{"disableChildPageNavigation":true}}}
import { act, use } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Link, MemoryRouter, Route, Routes } from 'react-router';
import { expect, it, vi } from 'vitest';

import PlatformRoot, { HydrateFallback } from '@/platform/root';
import NotFoundPage from '@/platform/routes/not-found';
import { HydrateFallback as SolutionHydrateFallback } from '@/solution/root';

import { waitForRender, withMounted } from '../render';
import { user } from './render';

it('opens documentation from the missing page in a separate tab', async () => {
    await withMounted(<NotFoundPage />, async (output) => {
        const docs = output.querySelector<HTMLAnchorElement>('a[href="/docs/"]');
        if (!docs) throw new Error('Missing documentation link');
        const click = new MouseEvent('click', { bubbles: true, cancelable: true });

        await act(async () => docs.dispatchEvent(click));

        expect(click.defaultPrevented).toBe(false);
        expect(docs.target).toBe('_blank');
        expect(docs.rel.split(' ')).toEqual(expect.arrayContaining(['noopener', 'noreferrer']));
        expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex, nofollow');
        expect(document.querySelector('link[rel="canonical"]')).toBeNull();
    });
});

function expectProtectedShell(output: HTMLElement) {
    expect(output.querySelector('nav, a, button')).toBeNull();
    expect(output.querySelector('[role="status"][aria-label="Loading page"] svg')).not.toBeNull();
    expect(output.textContent).not.toContain('private-id');
    expect(output.textContent).not.toContain('private-solution');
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
    expect(output.querySelector('nav')).toBeNull();
    expect(output.querySelector('[role="status"][aria-label="Loading solution"] svg')).not.toBeNull();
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
                expectProtectedShell(output);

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
                await waitForRender(() => expect(document.documentElement.dataset.theme).toBe('light'));
                expect(output.textContent).toBe('Home');

                // Act
                await act(async () => output.querySelector<HTMLAnchorElement>('a')?.click());

                // Assert
                expect(document.documentElement.dataset.theme).toBe('dark');
                expect(output.textContent).toBe('Account');

                // Act
                await act(async () => output.querySelector<HTMLAnchorElement>('a')?.click());

                // Assert
                await waitForRender(() => expect(document.documentElement.dataset.theme).toBe('light'));
                expect(output.textContent).toBe('Home');
            }
        );
    } finally {
        transport.mockRestore();
        if (cached === null) localStorage.removeItem('longlink:appearance');
        else localStorage.setItem('longlink:appearance', cached);
    }
});
