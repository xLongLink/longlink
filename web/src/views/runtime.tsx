import { z } from 'zod';
import * as React from 'react';
import * as components from './index';
import { compileView } from './compiler';
import { PendingRequests } from './pending';
import { createRoot } from 'react-dom/client';
import { ReportedError } from '@/lib/reported';
import { ErrorBoundary } from 'react-error-boundary';
import { createMenuNavigation, createUrlState } from './navigation';
import { appearanceSchema, type Appearance } from '@/lib/appearance';
import { Box, Empty, Spinner, ConfirmationProvider } from '@xlonglink/core/ui';
import { RequestContext, LinkNavigationContext, DialogActivityContext } from './capabilities';
import { QueryClient, QueryClientProvider, QueryErrorResetBoundary } from '@tanstack/react-query';
import {
    requestPayloadSchema,
    parametersSchema,
    type RequestOptions,
    downloadSchema,
    type ViewData,
    MENU_HASH_MAX_LENGTH,
    runtimeMessageSchema
} from './protocol';

declare global {
    interface Window {
        __VIEW_SESSION__: string;
    }
}

const session = window.__VIEW_SESSION__;
let initialized = false;

/** Presents bounded diagnostics without interpreting authored error text as markup. */
function ViewFailure({ title, message, retry }: { title: string; message: string; retry?: () => void }) {
    return (
        <Box role="status">
            <Empty
                icon="circle-x"
                title={<h2>{title}</h2>}
                description={<p style={{ overflowWrap: 'anywhere' }}>{message.slice(0, 1024)}</p>}
            >
                {retry && (
                    <components.Button type="button" variant="outline" onClick={retry}>
                        Retry
                    </components.Button>
                )}
            </Empty>
        </Box>
    );
}

function ViewBoundary({ client, children }: { client: QueryClient; children: React.ReactNode }) {
    return (
        <QueryClientProvider client={client}>
            <QueryErrorResetBoundary>
                {({ reset }) => (
                    <ErrorBoundary
                        onReset={reset}
                        fallbackRender={({ error, resetErrorBoundary }) => (
                            <ViewFailure
                                title="View could not be loaded"
                                message={error instanceof Error ? error.message : 'An unexpected View error occurred.'}
                                retry={resetErrorBoundary}
                            />
                        )}
                    >
                        <React.Suspense
                            fallback={
                                <Box minHeight="100dvh" width="100%" align="center" justify="center">
                                    <Spinner label="Loading View" />
                                </Box>
                            }
                        >
                            {children}
                        </React.Suspense>
                    </ErrorBoundary>
                )}
            </QueryErrorResetBoundary>
        </QueryClientProvider>
    );
}

const initialization = z
    .object({
        session: z.string(),
        source: z.string(),
        params: parametersSchema,
        appearance: appearanceSchema,
        hash: z.string().max(MENU_HASH_MAX_LENGTH).default(''),
        navigationBaseUrl: z.url({ protocol: /^https?$/u })
    })
    .strict();

/** Updates document appearance without reconciling or remounting the authored View. */
function renderAppearance(appearance: Appearance) {
    // An absent override lets color-scheme and dark utilities follow the live system preference.
    if (appearance.theme === 'system') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = appearance.theme;
}

function observeLayout(mount: HTMLElement, port: MessagePort) {
    const observer = new ResizeObserver(() => {
        const height = Math.ceil(mount.getBoundingClientRect().height);
        port.postMessage({ type: 'resize', height: Math.min(1_000_000, Math.max(1, height)) });
    });
    observer.observe(mount);

    let modalDepth = 0;
    let closed = false;
    function modalActivity(open: boolean) {
        if (closed) return;
        const wasOpen = modalDepth > 0;
        modalDepth += open ? 1 : -1;
        const isOpen = modalDepth > 0;
        if (wasOpen !== isOpen) port.postMessage({ type: 'modal', open: isOpen });
    }

    function disconnect() {
        closed = true;
        observer.disconnect();
        port.postMessage({ type: 'modal', open: false });
    }

    return { modalActivity, disconnect };
}

/** Admits source once, then accepts capabilities only over the transferred port. */
export function initialize(payload: unknown, port: MessagePort): void {
    if (initialized) return;
    const parsed = initialization.safeParse(payload);

    if (!parsed.success || parsed.data.session !== session) return;
    initialized = true;
    const mount = document.querySelector<HTMLElement>('#view');

    if (!mount) {
        port.close();

        return;
    }

    // Scope requests and cache state to this admitted sandbox's lifetime.
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { modalActivity, disconnect } = observeLayout(mount, port);

    const pending = new PendingRequests<ViewData>('Solution request timed out');
    const menu = createMenuNavigation(port, parsed.data.hash);
    const url = createUrlState(port);

    /** Requests a scoped Solution operation and refreshes cached data after successful writes. */
    async function request(path: string, options: RequestOptions = {}): Promise<ViewData> {
        const command = requestPayloadSchema.parse({
            ...options,
            type: 'request',
            path,
            method: options.method ?? 'GET'
        });

        // Chromium cannot upload disk-backed files received from an opaque-origin frame; copy bytes here.
        for (const entry of command.form ?? []) {
            const [, value] = entry;

            if (value instanceof Blob) {
                const bytes = await value.arrayBuffer();
                entry[1] =
                    value instanceof File
                        ? new File([bytes], value.name, { type: value.type, lastModified: value.lastModified })
                        : new Blob([bytes], { type: value.type });
            }
        }

        const data = await pending.request((id) => port.postMessage({ ...command, id }));

        // Refresh active data and mark inactive resources stale only after the write succeeds.
        if (command.method !== 'GET') await client.invalidateQueries({ queryKey: ['api'] });

        return data;
    }

    /** Asks the host to save an attachment without opening a document inside the sandbox. */
    async function download(path: string, filename: string): Promise<void> {
        const name = filename.replaceAll(/[/\\\p{Cc}]/gu, '_').slice(0, 256) || 'attachment';
        const command = downloadSchema.omit({ id: true }).parse({ type: 'download', path, filename: name });
        await pending.request((id) => port.postMessage({ ...command, id }));
    }

    /** Requests scoped Solution navigation. */
    function navigate(path: string): void {
        port.postMessage({ type: 'navigate', path });
    }

    const receive = (reply: MessageEvent<unknown>) => {
        const message = runtimeMessageSchema.safeParse(reply.data);
        if (!message.success) return;
        const { data } = message;
        if (!('type' in data)) {
            const waiter = pending.take(data.id);
            if (!waiter) return;
            if (data.ok) waiter.resolve(data.data);
            else waiter.reject(new ReportedError(data.error));
            return;
        }

        switch (data.type) {
            case 'menu': {
                menu.update(data.hash);
                return;
            }
            case 'url-state': {
                url.update(data);
                return;
            }
            case 'appearance': {
                renderAppearance(data.appearance);
                return;
            }
            case 'modal-layout': {
                const { bounds } = data;
                mount.style.position = bounds ? 'relative' : '';
                mount.style.left = bounds ? `${bounds.x}px` : '';
                mount.style.top = bounds ? `${bounds.y}px` : '';
                mount.style.width = bounds ? `${bounds.width}px` : '';
            }
        }
    };
    port.addEventListener('message', receive);
    port.start();

    const root = createRoot(mount);

    // Release all resources acquired by this initialized sandbox in one teardown.
    window.addEventListener(
        'pagehide',
        () => {
            port.removeEventListener('message', receive);
            disconnect();
            pending.dispose(new Error('View closed'));
            root.unmount();
            client.clear();
            port.close();
        },
        { once: true }
    );

    // Compilation and evaluation happen only in the sandbox, never in the Platform module graph.
    const renderView = () => {
        try {
            const View = compileView(parsed.data.source);
            const params = Object.freeze(parsed.data.params);
            return (
                <ViewBoundary client={client}>
                    <LinkNavigationContext value={{ baseUrl: parsed.data.navigationBaseUrl, navigate, download }}>
                        <url.Provider>
                            <menu.Provider>
                                <DialogActivityContext value={modalActivity}>
                                    <RequestContext value={request}>
                                        <ConfirmationProvider
                                            onVisibilityChange={modalActivity}
                                            onActionError={(error) => error instanceof ReportedError}
                                        >
                                            <View params={params} />
                                        </ConfirmationProvider>
                                    </RequestContext>
                                </DialogActivityContext>
                            </menu.Provider>
                        </url.Provider>
                    </LinkNavigationContext>
                </ViewBoundary>
            );
        } catch (error) {
            // Compilation diagnostics belong to the authored source, not privileged host state.
            return (
                <ViewFailure
                    title="View compilation failed"
                    message={
                        error instanceof Error
                            ? error.message
                            : 'Export a default JSX component without package imports.'
                    }
                />
            );
        }
    };

    const content = renderView();
    // Start from the handshake, then receive live preferences over the private port.
    renderAppearance(parsed.data.appearance);
    root.render(<section aria-label="Solution View">{content}</section>);
}
