// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, expect, it, vi } from 'vitest';

import { waitForRender } from '../render';
import {
    cleanupPage,
    observeView,
    pageClient,
    renderPage,
    sourceResponse,
    stubNavigation,
    waitForView
} from './solution-fixture';

afterEach(cleanupPage);

const source = 'export default function Settings() { return <Text>Settings</Text>; }';

async function prefetchSettings(event: string, settings: () => Response | Promise<Response>) {
    stubNavigation((url) =>
        url.endsWith('/settings.jsx') ? settings() : sourceResponse('export default () => null;')
    );
    const output = await renderPage('/home');
    const { frame: homeFrame } = await observeView(output);
    const link = output.querySelector<HTMLAnchorElement>('a[href="/settings"]');
    if (!link) throw new Error('Missing settings navigation');

    // Act
    await act(async () => link.dispatchEvent(new MouseEvent(event, { bubbles: true })));
    return { output, homeFrame, link };
}

type Navigation = Awaited<ReturnType<typeof prefetchSettings>>;

async function openSettings({ output, link, homeFrame }: Navigation) {
    await act(async () => link.click());
    await waitForRender(() => expect(output.querySelector('iframe')).not.toBe(homeFrame));
    const { frame, session, transfer } = await observeView(output);
    window.dispatchEvent(new MessageEvent('message', { source: frame.contentWindow, origin: 'null', data: session }));

    // Assert
    expect(transfer.mock.calls[0]?.[0]).toMatchObject({ source });
}

it.each(['pointerover', 'focusin'])('prefetches View source on %s and reuses it after navigation', async (event) => {
    // Arrange
    const pending = Promise.withResolvers<Response>();
    const settings = vi.fn(() => pending.promise);
    const navigation = await prefetchSettings(event, settings);

    // Assert
    await vi.waitFor(() => expect(settings).toHaveBeenCalledOnce());
    expect(navigation.output.querySelector<HTMLElement>('[data-path]')?.dataset.path).toBe('/home');
    expect(navigation.output.querySelector('iframe')).toBe(navigation.homeFrame);

    // Act
    await act(async () => pending.resolve(sourceResponse(source)));
    await vi.waitFor(() =>
        expect(pageClient().getQueryData(['api', 'solution-view', '/views.json', 'settings.jsx'])).toBe(source)
    );
    await openSettings(navigation);
    expect(settings).toHaveBeenCalledOnce();
});

it('keeps a failed prefetch silent and retries the View source on navigation', async () => {
    // Arrange
    const settings = vi.fn(() => sourceResponse(source)).mockReturnValueOnce(new Response(null, { status: 503 }));
    const navigation = await prefetchSettings('pointerover', settings);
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
    await openSettings(navigation);
    expect(settings).toHaveBeenCalledTimes(2);
});

it('reuses verified runtime assets across View navigation', async () => {
    // Arrange
    const runtimeResponse = vi.fn(() => sourceResponse(''));
    stubNavigation(() => sourceResponse('export default () => null;'), runtimeResponse);
    const output = await renderPage('/home');
    await waitForView(output);
    const initialFrame = output.querySelector('iframe');
    const link = output.querySelector<HTMLAnchorElement>('a[href="/settings"]');

    if (!link) throw new Error('Missing settings navigation');

    // Act
    await act(async () => link.click());

    // Assert
    await waitForRender(() => {
        expect(output.querySelector<HTMLElement>('[data-path]')?.dataset.path).toBe('/settings');
        expect(output.querySelector('iframe')).not.toBeNull();
        expect(output.querySelector('iframe')).not.toBe(initialFrame);
    });
    expect(runtimeResponse).toHaveBeenCalledTimes(2);
});
