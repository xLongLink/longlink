import * as timers from 'node:timers/promises';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { actEnvironment } from '@web/tests/act';
import { Router } from '@xlonglink/core/router';
import { ConfirmationProvider } from '@xlonglink/core/ui/confirmation';
import type { DetachedWindowAPI } from 'happy-dom';
import { act, type ReactNode } from 'react';
import { createRoot, type RootOptions } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { vi } from 'vitest';

import { AppearanceProvider } from '@/components/appearance';

export async function waitForRender(check: () => void) {
    const deadline = vi.getRealSystemTime() + 1000;
    // Flush each render before checking, keeping the wait between attempts inside act.
    for (;;) {
        await act(async () => {
            if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(5);
            await timers.setTimeout(5);
        });
        try {
            check();
            return;
        } catch (error) {
            if (vi.getRealSystemTime() >= deadline) throw error;
        }
    }
}

export function referencedElement(id: string | null) {
    if (id === null || id === '') return null;
    return document.querySelector<HTMLElement>(`#${CSS.escape(id)}`);
}

export function hasViewport(
    value: Window
): value is Window & { happyDOM: Pick<DetachedWindowAPI, 'setViewport' | 'settings'> } {
    return (
        'happyDOM' in value &&
        value.happyDOM !== null &&
        typeof value.happyDOM === 'object' &&
        'setViewport' in value.happyDOM &&
        typeof value.happyDOM.setViewport === 'function' &&
        'settings' in value.happyDOM
    );
}

export function providers(children: ReactNode, client: QueryClient, path = '/') {
    return (
        <MemoryRouter initialEntries={[path]}>
            <AppearanceProvider preference={{ theme: 'dark' }}>
                <div data-theme="dark">
                    <QueryClientProvider client={client}>
                        <Router>
                            <ConfirmationProvider>{children}</ConfirmationProvider>
                        </Router>
                    </QueryClientProvider>
                </div>
            </AppearanceProvider>
        </MemoryRouter>
    );
}

/** Renders a component through real theme, routing, and query providers without browser automation. */
export function renderStatic(children: ReactNode, path = '/', resources: readonly (readonly [string, object])[] = []) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });

    // Seed explicit server responses without replacing query or rendering behavior.
    for (const [resource, data] of resources) client.setQueryData(['api', resource], data);

    try {
        const output = document.createElement('section');
        output.innerHTML = renderToStaticMarkup(providers(children, client, path));

        return output;
    } finally {
        client.clear();
    }
}

/** Unmounts the interaction fixture, then clears its supplied or default query client. */
export async function withMounted(
    children: ReactNode,
    check: (output: HTMLElement) => Promise<void>,
    {
        path = '/',
        onCaughtError,
        client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
    }: { path?: string; client?: QueryClient; onCaughtError?: RootOptions['onCaughtError'] } = {}
) {
    try {
        await using root = mountRoot({ onCaughtError });
        await root.render(providers(children, client, path));
        await check(root.output);
    } finally {
        client.clear();
    }
}

export function mountRoot(options?: RootOptions) {
    const output = document.createElement('section');
    document.body.append(output);
    const root = createRoot(output, options);
    const environment = actEnvironment();

    return {
        output,
        async render(children: ReactNode) {
            await act(async () => root.render(children));
        },
        async [Symbol.asyncDispose]() {
            await this.unmount();
        },
        async unmount() {
            try {
                await act(async () => root.unmount());
            } finally {
                output.remove();
                environment[Symbol.dispose]();
            }
        }
    };
}
