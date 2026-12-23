// @vitest-environment happy-dom
import { createHash } from 'node:crypto';

import { act } from 'react';
import { afterEach, expect, it, vi } from 'vitest';

import { waitForRender } from '../render';
import { cleanupPage, connectView, pageClient, renderPage, sourceResponse, stubFetch } from './solution-fixture';

afterEach(cleanupPage);

function trackModules(initial: string) {
    let source = 'export const value = 1;';

    const moduleRequests: string[] = [];
    stubFetch((url) => {
        if (url.endsWith('/views.json')) {
            const modules = { 'entry.js': createHash('sha256').update(source).digest('hex') };
            return Response.json({
                views: [
                    { path: 'home.jsx', route: '/home' },
                    { path: 'settings.jsx', route: '/settings' }
                ],
                tabs: [{ route: '/home' }, { route: '/settings' }],
                runtime: {
                    version: createHash('sha256')
                        .update(`\n\n${JSON.stringify(modules)}`)
                        .digest('hex'),
                    modules
                }
            });
        }
        if (url.includes('/views/entry.js?')) {
            moduleRequests.push(url);

            if (moduleRequests.length === 1 && initial === 'unavailable') return new Response(null, { status: 503 });
            return sourceResponse(
                moduleRequests.length === 1 && initial === 'mismatched' ? 'wrong deployment' : source
            );
        }
        return sourceResponse('export default () => null;');
    });
    return {
        moduleRequests,
        get source() {
            return source;
        },
        replace: () => {
            source = 'export const value = 2;';
        }
    };
}

async function requestModule(output: HTMLElement, expected: unknown) {
    const replies: unknown[] = [];
    const port = await connectView(output, 1);
    port.on('message', (message: unknown) => {
        replies.push(message);
    });
    try {
        port.postMessage({ id: 1, path: 'entry.js' });
        await vi.waitFor(() => expect(replies).toEqual([expected]));
    } finally {
        port.close();
    }
}

async function navigate(output: HTMLElement, path: string) {
    const previousFrame = output.querySelector('iframe');
    const link = output.querySelector<HTMLAnchorElement>(`a[href="${path}"]`);
    if (!link) throw new Error('Missing View navigation');

    await act(async () => link.click());
    await waitForRender(() => {
        expect(output.querySelector<HTMLElement>('[data-path]')?.dataset.path).toBe(path);
        expect(output.querySelector('iframe')).not.toBe(previousFrame);
    });
}

async function refresh(output: HTMLElement) {
    const previousFrame = output.querySelector('iframe');
    await act(async () => {
        await pageClient().invalidateQueries({ queryKey: ['api', '/views.json'] });
    });
    await waitForRender(() => expect(output.querySelector('iframe')).not.toBe(previousFrame));
}

async function revisitViews(output: HTMLElement, source: string) {
    for (const path of ['/settings', '/home']) {
        await navigate(output, path);
        await requestModule(output, { id: 1, source });
    }
}

it.each(['verified', 'mismatched', 'unavailable'])(
    'reuses only verified modules across fresh sandboxes after an initially %s response',
    async (initial) => {
        // Arrange
        const modules = trackModules(initial);
        const output = await renderPage('/home');

        // Act
        await requestModule(
            output,
            initial === 'verified' ? { id: 1, source: modules.source } : { id: 1, error: 'Solution module unavailable' }
        );
        await revisitViews(output, modules.source);
        expect(modules.moduleRequests).toHaveLength(initial === 'verified' ? 1 : 2);

        // Act
        modules.replace();
        await refresh(output);
        await requestModule(output, { id: 1, source: modules.source });

        // Assert
        expect(modules.moduleRequests).toHaveLength(initial === 'verified' ? 2 : 3);
        expect(new URL(modules.moduleRequests.at(-1) ?? '').search).not.toBe(
            new URL(modules.moduleRequests[0] ?? '').search
        );
    }
);
