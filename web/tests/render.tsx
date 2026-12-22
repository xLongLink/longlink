import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Router } from '@xlonglink/core/router';
import { ConfirmationProvider } from '@xlonglink/core/ui/confirmation';
import type { DetachedWindowAPI } from 'happy-dom';
import { act } from 'react';
import type { ReactNode } from 'react';
import { createRoot, type RootOptions } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';

import { AppearanceProvider } from '@/components/appearance';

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

/** Renders a component through real theme, routing, and query providers without browser automation. */
export function renderStatic(children: ReactNode, path = '/', resources: readonly (readonly [string, object])[] = []) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });

    // Seed explicit server responses without replacing query or rendering behavior.
    for (const [resource, data] of resources) client.setQueryData(['api', resource], data);

    try {
        const markup = renderToStaticMarkup(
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

        const output = document.createElement('section');
        output.innerHTML = markup;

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
    const root = mountRoot({ onCaughtError });

    try {
        await root.render(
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
        await check(root.output);
    } finally {
        await root.unmount();
        client.clear();
    }
}

export function mountRoot(options?: RootOptions) {
    const output = document.createElement('section');
    document.body.append(output);
    const root = createRoot(output, options);
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
    Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { configurable: true, writable: true, value: true });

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
                if (previous) Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', previous);
                else Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
            }
        }
    };
}
