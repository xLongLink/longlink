// @vitest-environment happy-dom
import { createHash } from 'node:crypto';

import { act } from 'react';
import { expect, it, vi } from 'vitest';

import { manifestResponse, pageClient, renderPage, sourceResponse, stubFetch, unmountPage } from './solution-fixture';

function mismatchedAssets() {
    // Arrange
    const version = 'a'.repeat(64);
    const assets: { path: string; version: string | null; status: number }[] = [];
    stubFetch(
        (url) => {
            if (url.endsWith('/views.json'))
                return Response.json({
                    views: [{ path: 'home.jsx', route: '/home' }],
                    tabs: [{ route: '/home' }],
                    runtime: { version, modules: {} }
                });

            if (url.endsWith('/home.jsx'))
                return sourceResponse('export default function Home() { return <Text>Home</Text>; }');

            throw new Error(`Unexpected request ${url}`);
        },
        (url) => {
            const response = sourceResponse('');
            const assetUrl = new URL(url);
            assets.push({ path: assetUrl.pathname, version: assetUrl.searchParams.get('v'), status: response.status });

            return response;
        }
    );

    return { assets, version };
}

it('rejects runtime assets that load successfully but do not match the manifest version', async () => {
    const { assets, version } = mismatchedAssets();
    // Act
    const output = await renderPage('/home');

    // Assert
    await act(async () =>
        vi.waitFor(() =>
            expect(output.textContent).toContain(
                'The View runtime assets could not be loaded or did not match the manifest.'
            )
        )
    );
    expect(output.textContent).toContain('Unable to load this View');
    expect(assets).toHaveLength(2);
    expect(assets).toEqual(
        expect.arrayContaining([
            { path: '/views/runtime.js', version, status: 200 },
            { path: '/views/runtime.css', version, status: 200 }
        ])
    );
    expect(output.querySelector('iframe')).toBeNull();
});

function pendingAssets() {
    const source = Promise.withResolvers<Response>();
    const script = Promise.withResolvers<Response>();
    const styles = Promise.withResolvers<Response>();
    const requests: string[] = [];
    stubFetch(
        async (url) => {
            if (url.endsWith('/views.json')) return manifestResponse([{ path: 'home.jsx', route: '/home' }]);
            requests.push(new URL(url).pathname);

            return source.promise;
        },
        async (url) => {
            const path = new URL(url).pathname;
            requests.push(path);

            return path.endsWith('.js') ? script.promise : styles.promise;
        }
    );

    return { source, script, styles, requests };
}

async function resolveFirst(
    output: HTMLElement,
    first: string,
    { source, script, styles, requests }: ReturnType<typeof pendingAssets>
) {
    // Assert
    await vi.waitFor(() =>
        expect(requests).toEqual(expect.arrayContaining(['/home.jsx', '/views/runtime.js', '/views/runtime.css']))
    );
    expect(output.querySelector('iframe')).toBeNull();
    await act(async () => {
        script.resolve(sourceResponse(''));
        if (first === 'source') source.resolve(sourceResponse('export default () => null;'));
        else styles.resolve(sourceResponse(''));
    });
    await vi.waitFor(() =>
        expect(
            pageClient().getQueryState(
                first === 'source'
                    ? ['api', 'solution-view', '/views.json', 'home.jsx']
                    : [
                          'view-runtime',
                          '/',
                          { version: createHash('sha256').update('\n\n{}').digest('hex'), modules: {} }
                      ]
            )?.status
        ).toBe('success')
    );
    expect(output.querySelector('iframe')).toBeNull();
}

it.each(['source', 'runtime'])(
    'overlaps source and runtime requests and waits for both when %s finishes first',
    async (first) => {
        // Arrange
        const assets = pendingAssets();
        const { source, styles } = assets;
        const output = await renderPage('/home');
        await resolveFirst(output, first, assets);
        await act(async () => {
            if (first === 'source') styles.resolve(sourceResponse(''));
            else source.resolve(sourceResponse('export default () => null;'));
        });
        await vi.waitFor(() => expect(output.querySelector('iframe')?.srcdoc).toContain('Content-Security-Policy'));
    }
);

function captureStartup() {
    const response = Promise.withResolvers<Response>();
    const requests: Request[] = [];
    const pending = async (_url: string, request: Request) => {
        requests.push(request);

        return response.promise;
    };
    stubFetch(
        async (url, request) =>
            url.endsWith('/views.json')
                ? manifestResponse([{ path: 'home.jsx', route: '/home' }])
                : pending(url, request),
        pending
    );
    return { requests, response };
}

it('aborts source and runtime requests when the page unmounts during startup', async () => {
    // Arrange
    const { requests, response } = captureStartup();
    const output = await renderPage('/home');
    await vi.waitFor(() => expect(requests).toHaveLength(3));
    expect(requests.every((request) => !request.signal.aborted)).toBe(true);

    // Act
    await unmountPage();

    // Assert
    expect(requests.every((request) => request.signal.aborted)).toBe(true);
    await act(async () => response.resolve(sourceResponse('')));
    expect(output.querySelector('iframe')).toBeNull();
});

it('renders a startup failure when the isolated View never becomes ready', async () => {
    // Arrange
    vi.useFakeTimers();
    stubFetch((url) =>
        url.endsWith('/views.json')
            ? manifestResponse([{ path: 'home.jsx', route: '/home' }])
            : sourceResponse('export default function Home() { return <Text>Home</Text>; }')
    );

    // Wait until the isolated frame has started before advancing its readiness deadline.
    const output = await renderPage('/home');
    await vi.waitFor(() => expect(output.querySelector('iframe')?.srcdoc).toContain('Content-Security-Policy'));

    // Missing bootstrap readiness fails visibly instead of leaving a blank sandbox indefinitely.
    await act(async () => vi.advanceTimersByTimeAsync(10_000));
    expect(output.textContent).toContain('Unable to load this View');
    expect(output.querySelector('iframe')).toBeNull();
});
