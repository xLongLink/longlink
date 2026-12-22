// @vitest-environment happy-dom
import { createHash } from 'node:crypto';

import { noop } from 'es-toolkit';
import Cookies from 'js-cookie';
import { act } from 'react';
import { expect, it, vi } from 'vitest';

import { developmentCookie } from '@/solution/development';

import { manifestResponse, pageClient, renderPage, sourceResponse, stubFetch } from './solution-fixture';

it.each([
    {
        name: 'an empty manifest response',
        response: () => manifestResponse([]),
        initialPath: '/',
        title: 'Unexpected solution response'
    },
    {
        name: 'a view failure after loading the manifest',
        response: (url: string) => {
            if (url.endsWith('/views.json')) return manifestResponse([{ path: 'home.jsx', route: '/home' }]);

            return Response.json({ detail: 'View unavailable' }, { status: 503 });
        },
        initialPath: '/home',
        title: 'Unable to load this view'
    }
])('renders an error without opening a View for $name', async ({ response, initialPath, title }) => {
    // Arrange
    stubFetch(response);

    // Act
    const output = await renderPage(initialPath);

    // Assert
    await act(async () => vi.waitFor(() => expect(output.querySelector('h1')?.textContent).toBe(title)));
    expect(output.querySelector('iframe')).toBeNull();
});

function expectLoading(output: HTMLElement) {
    const progress = output.querySelector('[data-slot="spinner"]');

    expect(progress).not.toBeNull();
    expect(progress?.getAttribute('aria-label')).toBe('Loading');
    expect(output.querySelector('iframe')).toBeNull();
}

it('replaces a pending manifest indicator with the eventual failure without exposing a frame', async () => {
    const { promise: pending, resolve: finish } = Promise.withResolvers<Response>();

    stubFetch(async () => await pending);
    const output = await renderPage('/home');
    expectLoading(output);
    await act(async () => finish(Response.json({ detail: 'Unavailable' }, { status: 503 })));
    await vi.waitFor(() => expect(output.querySelector('h1')?.textContent).toBe('Unable to load this solution'));
    expect(output.querySelector('[data-slot="spinner"]')).toBeNull();
    expect(output.querySelector('iframe')).toBeNull();
});

function pendingManifest() {
    const manifest = Promise.withResolvers<Response>();
    let removed = false;
    stubFetch(async (url) => {
        if (!url.endsWith('/views.json')) return sourceResponse('export default function Home() { return null; }');
        return removed ? manifestResponse([]) : manifest.promise;
    });
    return {
        manifest,
        remove: () => {
            removed = true;
        }
    };
}

it('updates titles from a pending manifest to Home and then not found', async () => {
    // Arrange
    const { manifest, remove } = pendingManifest();
    const output = await renderPage('/home');
    expect(document.querySelector('title')?.textContent).toBe('LongLink');

    // Act
    await act(async () =>
        manifest.resolve(manifestResponse([{ path: 'home.jsx', route: '/home' }], [{ route: '/home', label: 'Home' }]))
    );

    // Assert
    await act(async () =>
        vi.waitFor(() => expect(document.querySelector('title')?.textContent).toBe('Home | LongLink'))
    );

    // Act
    remove();
    await act(async () => {
        await pageClient().invalidateQueries({ queryKey: ['api', '/views.json'] });
    });

    // Assert
    await act(async () => vi.waitFor(() => expect(document.title).toBe('Page Not Found | LongLink')));
    expect(output.querySelector('h1')?.textContent).toBe("We can't find that page");
});

it('redirects the solution base to the first tab', async () => {
    // Arrange
    stubFetch((url) =>
        url.endsWith('/views.json')
            ? manifestResponse([
                  { path: 'index.jsx', route: '/' },
                  { path: 'home.jsx', route: '/home' }
              ])
            : sourceResponse('export default function Home() { return <Text>Home</Text>; }')
    );

    // Act
    const output = await renderPage('/');

    // Assert
    // Router navigation does not settle inside act, so observe it directly.
    await vi.waitFor(() => expect(output.querySelector<HTMLElement>('[data-path]')?.dataset.path).toBe('/home'));
    expect(output.querySelector('[aria-label="Section navigation"] a[aria-current="page"]')?.getAttribute('href')).toBe(
        '/home'
    );
    await vi.waitFor(() => expect(output.querySelector('iframe')?.srcdoc).toContain('Content-Security-Policy'));
});

it.each(['available', 'empty', 'absent'] as const)(
    'exposes development profiles only when users are %s',
    async (users) => {
        // Arrange
        const user = { role: 'reviewer', user: { id: 'reviewer-1', name: 'Reviewer', email: 'review@example.com' } };
        stubFetch((url) => {
            if (!url.endsWith('/views.json')) return sourceResponse('export default function Home() { return null; }');

            const profiles = { available: [user], empty: [], absent: undefined };
            const developmentUsers = profiles[users];

            return Response.json({
                views: [{ path: 'home.jsx', route: '/home' }],
                runtime: { version: createHash('sha256').update('\n\n{}').digest('hex'), modules: {} },
                tabs: [{ route: '/home' }],
                development_users: developmentUsers
            });
        });

        try {
            // Act
            const output = await renderPage('/home');
            await vi.waitFor(() => expect(output.querySelector('iframe')?.srcdoc).toContain('Content-Security-Policy'));

            // Assert
            expect(output.querySelector('[aria-label="Reviewer"]') !== null).toBe(users === 'available');
            expect(document.cookie.includes(developmentCookie)).toBe(users === 'available');
        } finally {
            Cookies.remove(developmentCookie);
        }
    }
);

it('honors explicit tab order and labels while resolving unlabeled tabs from View filenames', async () => {
    stubFetch((url) =>
        url.endsWith('/views.json')
            ? manifestResponse(
                  [
                      { path: 'home.jsx', route: '/home' },
                      { path: 'purchase-orders.jsx', route: '/orders' },
                      { path: 'settings.jsx', route: '/settings' }
                  ],
                  [{ route: '/settings', label: 'Preferences' }, { route: '/orders' }]
              )
            : sourceResponse('export default function Page() { return <Text>Content</Text>; }')
    );

    const output = await renderPage('/');
    await vi.waitFor(async () => {
        await act(async () => noop());
        expect(output.querySelector<HTMLElement>('[data-path]')?.dataset.path).toBe('/settings');
        expect(output.querySelector('iframe')?.srcdoc).toContain('Content-Security-Policy');
    });
    const links = [
        ...output.querySelectorAll<HTMLAnchorElement>(
            '[aria-label="Section navigation"] a:not([aria-label="LongLink home"])'
        )
    ];
    expect(links.map((link) => [link.getAttribute('href'), link.textContent])).toEqual([
        ['/settings', 'Preferences'],
        ['/orders', 'Purchase Orders']
    ]);
    await act(async () => links[1].click());
    await vi.waitFor(async () => {
        await act(async () => noop());
        expect(output.querySelector<HTMLElement>('[data-path]')?.dataset.path).toBe('/orders');
        expect(output.querySelector('iframe')?.srcdoc).toContain('Content-Security-Policy');
    });
    expect(document.title).toBe('Purchase Orders | LongLink');
});

it('does not infer navigation or redirect when the manifest explicitly disables tabs', async () => {
    stubFetch((url) =>
        url.endsWith('/views.json')
            ? manifestResponse(
                  [
                      { path: 'index.jsx', route: '/' },
                      { path: 'home.jsx', route: '/home' }
                  ],
                  []
              )
            : sourceResponse('export default function Page() { return <Text>Content</Text>; }')
    );

    const output = await renderPage('/');
    await vi.waitFor(async () => {
        await act(async () => noop());
        expect(output.querySelector('iframe')?.srcdoc).toContain('Content-Security-Policy');
    });
    expect(output.querySelector<HTMLElement>('[data-path]')?.dataset.path).toBe('/');
    expect(output.querySelector('[aria-label="Section navigation"] a:not([aria-label="LongLink home"])')).toBeNull();
});

it('rejects an external manifest view path before fetching the view', async () => {
    // Arrange
    const fetchRequest = vi.fn((url: string) => {
        if (url.endsWith('/views.json'))
            return manifestResponse([{ path: 'https://example.com/view.jsx', route: '/home' }]);
        throw new Error('View fetch must not occur');
    });

    stubFetch(fetchRequest);

    // Act
    const output = await renderPage('/home');

    // Assert
    await act(async () => vi.waitFor(() => expect(output.textContent).toContain('Unable to load this solution')));
    expect(fetchRequest).toHaveBeenCalledOnce();
});
it('rejects unmatched routes', async () => {
    // Arrange
    const response = vi.fn((url: string) => {
        if (url.endsWith('/views.json')) return manifestResponse([{ path: 'issue.jsx', route: '/issues/:issueId' }]);
        throw new Error('View fetch must not occur for an unmatched route');
    });

    stubFetch(response);

    // Act
    const output = await renderPage('/missing');

    // Assert
    await act(async () => vi.waitFor(() => expect(output.textContent).toContain("We can't find that page")));
    expect(response).toHaveBeenCalledOnce();
});
