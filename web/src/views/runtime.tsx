import { QueryClient, QueryClientProvider, QueryErrorResetBoundary } from '@tanstack/react-query';
import { Box, ConfirmationProvider, Empty, Spinner } from '@xlonglink/core/ui';
import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { ErrorBoundary } from 'react-error-boundary';
import { z } from 'zod';

import { appearanceSchema } from '@/lib/appearance';
import { ReportedError } from '@/lib/reported';

import { DialogActivityContext, LinkNavigationContext, RequestContext } from './capabilities';
import { type CompileOptions, compileView } from './compiler';
import * as components from './index';
import { observeLayout, renderAppearance, updateLayout } from './layout';
import { createMenuNavigation, createUrlState } from './navigation';
import { PendingRequests } from './pending';
import {
    downloadSchema,
    MENU_HASH_MAX_LENGTH,
    parametersSchema,
    type RequestOptions,
    requestPayloadSchema,
    runtimeMessageSchema,
    type ViewData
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
            <Empty icon="circle-x" title={<h2>{title}</h2>} description={message.slice(0, 1024)}>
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

type Initialization = z.output<typeof initialization>;

function createRuntime(mount: HTMLElement, port: MessagePort, data: Initialization) {
    // Scope requests and cache state to this admitted sandbox's lifetime.
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { modalActivity, disconnect } = observeLayout(mount, port);

    const pending = new PendingRequests<ViewData>('Solution request timed out');
    const menu = createMenuNavigation(port, data.hash);
    const url = createUrlState(port);
    return { client, modalActivity, disconnect, pending, menu, url, mount, port };
}

type Runtime = ReturnType<typeof createRuntime>;

function capabilities({ port, pending, client }: Runtime) {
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
    return { request, download, navigate };
}

type Message = z.output<typeof runtimeMessageSchema>;

function updateView({ menu, url, mount }: Runtime, data: Extract<Message, { type: string }>) {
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
            updateLayout(mount, data);
            return;
        }
        default: {
            throw new Error('Unknown View update');
        }
    }
}

function listen(runtime: Runtime) {
    const { port, pending } = runtime;
    const receive = (reply: MessageEvent<unknown>) => {
        const message = runtimeMessageSchema.safeParse(reply.data);
        if (!message.success) return;
        const { data } = message;
        if ('type' in data) return updateView(runtime, data);
        const waiter = pending.take(data.id);
        if (!waiter) return;
        if (data.ok) waiter.resolve(data.data);
        else waiter.reject(new ReportedError(data.error));
    };
    port.addEventListener('message', receive);
    port.start();
    return () => port.removeEventListener('message', receive);
}

async function mountView(runtime: Runtime, data: Initialization, load?: CompileOptions['load']) {
    const { mount, disconnect, pending, client, port } = runtime;
    const stop = listen(runtime);
    const root = createRoot(mount);
    const controller = new AbortController();

    // Release all resources acquired by this initialized sandbox in one teardown.
    window.addEventListener(
        'pagehide',
        () => {
            controller.abort();
            stop();
            disconnect();
            pending.dispose(new Error('View closed'));
            root.unmount();
            client.clear();
            port.close();
        },
        { once: true }
    );

    // Start from the handshake, then receive live preferences over the private port.
    renderAppearance(data.appearance);
    const content = await renderView(runtime, data, { signal: controller.signal, load });
    if (controller.signal.aborted) return;
    root.render(<section aria-label="Solution View">{content}</section>);
}

// Compilation and evaluation happen only in the sandbox, never in the Platform module graph.
async function renderView(runtime: Runtime, data: Initialization, options: CompileOptions) {
    const { client, url, menu, modalActivity } = runtime;
    const { navigate, download, request } = capabilities(runtime);
    try {
        const View = await compileView(data.source, options);
        const params = Object.freeze(data.params);
        return (
            <ViewBoundary client={client}>
                <LinkNavigationContext value={{ baseUrl: data.navigationBaseUrl, navigate, download }}>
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
                    error instanceof Error ? error.message : 'Export a default JSX component without package imports.'
                }
            />
        );
    }
}

/** Admits source once, then accepts capabilities only over the transferred port. */
export async function initialize(payload: unknown, port: MessagePort, load?: CompileOptions['load']): Promise<void> {
    if (initialized) return;
    const parsed = initialization.safeParse(payload);

    if (!parsed.success || parsed.data.session !== session) return;
    initialized = true;
    const mount = document.querySelector<HTMLElement>('#view');

    if (!mount) {
        port.close();

        return;
    }

    const runtime = createRuntime(mount, port, parsed.data);
    await mountView(runtime, parsed.data, load);
}
