// @vitest-environment happy-dom
import { act } from 'react';
import { expect, it, vi } from 'vitest';

import { manifestResponse, observeView, pageClient, renderPage, sourceResponse, stubFetch } from './solution-fixture';

async function prefetchSettings(event: string) {
    const output = await renderPage('/home');
    const { frame: homeFrame } = await observeView(output);
    const link = output.querySelector<HTMLAnchorElement>('a[href="/settings"]');
    if (!link) throw new Error('Missing settings navigation');

    // Act
    await act(async () => link.dispatchEvent(new MouseEvent(event, { bubbles: true })));
    return { output, homeFrame, link };
}

type Navigation = Awaited<ReturnType<typeof prefetchSettings>>;

async function openSettings({ output, link, homeFrame }: Navigation, source: string) {
    await act(async () => link.click());
    await vi.waitFor(() => expect(output.querySelector('iframe')).not.toBe(homeFrame));
    const { frame, session, transfer } = await observeView(output);
    window.dispatchEvent(new MessageEvent('message', { source: frame.contentWindow, origin: 'null', data: session }));

    // Assert
    expect(transfer.mock.calls[0]?.[0]).toMatchObject({ source });
}

function pendingSettings() {
    const settings = Promise.withResolvers<Response>();
    const source = 'export default function Settings() { return <Text>Settings</Text>; }';
    let requests = 0;
    stubFetch(async (url) => {
        if (url.endsWith('/views.json'))
            return manifestResponse([
                { path: 'home.jsx', route: '/home' },
                { path: 'settings.jsx', route: '/settings' }
            ]);
        if (url.endsWith('/settings.jsx')) {
            requests += 1;
            return settings.promise;
        }
        return sourceResponse('export default () => null;');
    });
    return {
        settings,
        source,
        get requests() {
            return requests;
        }
    };
}

it.each(['pointerover', 'focusin'])('prefetches View source on %s and reuses it after navigation', async (event) => {
    // Arrange
    const pending = pendingSettings();
    const { source } = pending;
    const navigation = await prefetchSettings(event);

    // Assert
    await vi.waitFor(() => expect(pending.requests).toBe(1));
    expect(navigation.output.querySelector<HTMLElement>('[data-path]')?.dataset.path).toBe('/home');
    expect(navigation.output.querySelector('iframe')).toBe(navigation.homeFrame);

    // Act
    await act(async () => pending.settings.resolve(sourceResponse(source)));
    await vi.waitFor(() =>
        expect(pageClient().getQueryData(['api', 'solution-view', '/views.json', 'settings.jsx'])).toBe(source)
    );
    await openSettings(navigation, source);
    expect(pending.requests).toBe(1);
});

function failedPrefetch() {
    let requests = 0;
    const source = 'export default function Settings() { return null; }';
    stubFetch((url) => {
        if (url.endsWith('/views.json'))
            return manifestResponse([
                { path: 'home.jsx', route: '/home' },
                { path: 'settings.jsx', route: '/settings' }
            ]);
        if (url.endsWith('/settings.jsx')) {
            requests += 1;
            return requests === 1 ? new Response(null, { status: 503 }) : sourceResponse(source);
        }
        return sourceResponse('export default () => null;');
    });
    return {
        source,
        get requests() {
            return requests;
        }
    };
}

it('keeps a failed prefetch silent and retries the View source on navigation', async () => {
    // Arrange
    const failed = failedPrefetch();
    const navigation = await prefetchSettings('pointerover');
    const { output, homeFrame } = navigation;
    await vi.waitFor(() =>
        expect(pageClient().getQueryState(['api', 'solution-view', '/views.json', 'settings.jsx'])?.status).toBe(
            'error'
        )
    );

    // Assert
    expect(output.querySelector('iframe')).toBe(homeFrame);
    expect(output.textContent).not.toContain('Unable to load this view');

    // Act
    await openSettings(navigation, failed.source);
    expect(failed.requests).toBe(2);
});

it('reuses verified runtime assets across View navigation', async () => {
    // Arrange
    const runtimeResponse = vi.fn(() => sourceResponse(''));
    stubFetch(
        (url) =>
            url.endsWith('/views.json')
                ? manifestResponse([
                      { path: 'home.jsx', route: '/home' },
                      { path: 'settings.jsx', route: '/settings' }
                  ])
                : sourceResponse('export default () => null;'),
        runtimeResponse
    );
    const output = await renderPage('/home');
    await vi.waitFor(() => expect(output.querySelector('iframe')).not.toBeNull());
    const initialFrame = output.querySelector('iframe');
    const link = output.querySelector<HTMLAnchorElement>('a[href="/settings"]');

    if (!link) throw new Error('Missing settings navigation');

    // Act
    await act(async () => link.click());

    // Assert
    await vi.waitFor(() => {
        expect(output.querySelector<HTMLElement>('[data-path]')?.dataset.path).toBe('/settings');
        expect(output.querySelector('iframe')).not.toBeNull();
        expect(output.querySelector('iframe')).not.toBe(initialFrame);
    });
    expect(runtimeResponse).toHaveBeenCalledTimes(2);
});
