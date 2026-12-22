// @vitest-environment happy-dom
import { noop } from 'es-toolkit';
import { act } from 'react';
import { expect, it, vi } from 'vitest';

import { manifestResponse, observeView, pageClient, renderPage, sourceResponse, stubFetch } from './solution-fixture';

function pendingNavigation() {
    const previousSource = Promise.withResolvers<Response>();
    const runtime = Promise.withResolvers<Response>();
    const assets: Request[] = [];
    const observed: { previousRequest?: Request } = {};
    const source = 'export default function Settings() { return null; }';
    stubFetch(
        async (url, request) => {
            if (url.endsWith('/views.json'))
                return manifestResponse([
                    { path: 'home.jsx', route: '/home' },
                    { path: 'settings.jsx', route: '/settings' }
                ]);
            if (url.endsWith('/home.jsx')) {
                observed.previousRequest = request;

                return previousSource.promise;
            }

            return sourceResponse(source);
        },
        async (_url, request) => {
            assets.push(request);
            const response = await runtime.promise;

            return response.clone();
        }
    );
    return { previousSource, runtime, assets, observed, source };
}

type Navigation = ReturnType<typeof pendingNavigation>;

async function changeTab(output: HTMLElement, { observed, assets }: Navigation) {
    await vi.waitFor(() => {
        expect(observed.previousRequest).toBeDefined();
        expect(assets).toHaveLength(2);
    });
    const link = output.querySelector<HTMLAnchorElement>('a[href="/settings"]');

    if (!link) throw new Error('Missing settings navigation');

    // Act
    await act(async () => link.click());
    await vi.waitFor(() => expect(output.querySelector<HTMLElement>('[data-path]')?.dataset.path).toBe('/settings'));

    // Assert
    expect(observed.previousRequest?.signal.aborted).toBe(true);
    expect(assets.every((request) => !request.signal.aborted)).toBe(true);
    expect(assets).toHaveLength(2);
    expect(output.querySelector('iframe')).toBeNull();
}

it('keeps pending runtime requests alive across tab navigation without retaining the previous source', async () => {
    // Arrange
    const pending = pendingNavigation();
    const { previousSource, runtime, source, assets } = pending;
    const output = await renderPage('/home');
    await changeTab(output, pending);
    await act(async () => {
        previousSource.resolve(sourceResponse('export default function Home() { return null; }'));
        runtime.resolve(sourceResponse(''));
    });
    const { frame, session, transfer } = await observeView(output);
    window.dispatchEvent(new MessageEvent('message', { source: frame.contentWindow, origin: 'null', data: session }));
    expect(transfer.mock.calls[0]?.[0]).toMatchObject({ source, params: {} });
    expect(assets).toHaveLength(2);
});

function failedRuntime() {
    let available = false;
    const runtimeResponse = vi.fn(() => (available ? sourceResponse('') : new Response(null, { status: 503 })));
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
    return {
        runtimeResponse,
        restore: () => {
            available = true;
        }
    };
}

async function findRecovery(output: HTMLElement, recovery: string) {
    await vi.waitFor(() => expect(output.textContent).toContain('Unable to load this View'));
    expect(output.querySelector('iframe')).toBeNull();
    const control =
        recovery === 'navigation'
            ? output.querySelector<HTMLAnchorElement>('a[href="/settings"]')
            : [...output.querySelectorAll('button')].find((button) => button.textContent === 'Retry');

    if (!control) throw new Error('Missing recovery control');
    return control;
}

it.each(['navigation', 'retry'])('recovers a failed runtime through %s', async (recovery) => {
    // Arrange
    const { runtimeResponse, restore } = failedRuntime();
    const output = await renderPage('/home');
    const control = await findRecovery(output, recovery);
    const failedRequests = runtimeResponse.mock.calls.length;
    // Act
    restore();
    await act(async () => control.click());

    // Assert
    await vi.waitFor(() => expect(output.querySelector('iframe')?.srcdoc).toContain('Content-Security-Policy'));
    expect(runtimeResponse).toHaveBeenCalledTimes(failedRequests + 2);
    if (recovery === 'navigation')
        expect(output.querySelector<HTMLElement>('[data-path]')?.dataset.path).toBe('/settings');
});

function failedStartup() {
    let available = false;
    const sourceResponseForAttempt = vi.fn(() =>
        available ? sourceResponse('export default () => null;') : new Response(null, { status: 503 })
    );
    const runtimeResponse = vi.fn(() => (available ? sourceResponse('') : new Response(null, { status: 503 })));
    stubFetch(
        (url) =>
            url.endsWith('/views.json')
                ? manifestResponse([{ path: 'home.jsx', route: '/home' }])
                : sourceResponseForAttempt(),
        runtimeResponse
    );
    return {
        runtimeResponse,
        sourceResponseForAttempt,
        restore: () => {
            available = true;
        }
    };
}

async function findRetry(output: HTMLElement) {
    await vi.waitFor(async () => {
        await act(async () => noop());
        expect(output.querySelector('h1')?.textContent).toBe('Unable to load this view');
        expect(
            pageClient()
                .getQueryCache()
                .findAll({ queryKey: ['view-runtime'] })
                .some((query) => query.state.status === 'error')
        ).toBe(true);
    });
    expect(output.querySelector('iframe')).toBeNull();
    const retry = [...output.querySelectorAll('button')].find((button) => button.textContent === 'Retry');

    if (!retry) throw new Error('Missing source retry');
    return retry;
}

it('retries failed source and runtime together from the source error', async () => {
    // Arrange
    const { runtimeResponse, sourceResponseForAttempt, restore } = failedStartup();
    const output = await renderPage('/home');
    const retry = await findRetry(output);
    const failedRuntimeRequests = runtimeResponse.mock.calls.length;
    const failedSourceRequests = sourceResponseForAttempt.mock.calls.length;

    // Act
    restore();
    await act(async () => retry.click());

    // Assert
    await vi.waitFor(() => expect(output.querySelector('iframe')?.srcdoc).toContain('Content-Security-Policy'));
    expect(sourceResponseForAttempt).toHaveBeenCalledTimes(failedSourceRequests + 1);
    expect(runtimeResponse).toHaveBeenCalledTimes(failedRuntimeRequests + 2);
});
