import { z } from 'zod';
import * as React from 'react';
import * as components from './index';
import { CircleX } from 'lucide-react';
import { compileView } from './compiler';
import { PendingRequests } from './pending';
import { createRoot } from 'react-dom/client';
import { ReportedError } from '@/lib/reported';
import { ErrorBoundary } from 'react-error-boundary';
import { Spinner } from '@/components/shadcn/spinner';
import { appearanceSchema, type Appearance } from '@/lib/appearance';
import { ConfirmationProvider } from '@/components/longlink/action/confirmation';
import { Alert, AlertTitle, AlertDescription, AlertAction } from '@/components/reui/alert';
import { QueryClient, QueryClientProvider, QueryErrorResetBoundary } from '@tanstack/react-query';
import {
    RequestContext,
    LinkNavigationContext,
    MenuNavigationContext,
    UrlStateContext,
    DialogActivityContext
} from '@/lib/view-capabilities';
import {
    requestPayloadSchema,
    parametersSchema,
    type RequestOptions,
    downloadSchema,
    type ViewData,
    menuSelectionSchema,
    MENU_HASH_MAX_LENGTH,
    urlSubscriptionSchema,
    urlSelectionSchema,
    runtimeMessageSchema
} from './protocol';
import '../theme.css';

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
        <Alert role="status" variant="destructive">
            <CircleX aria-hidden="true" />
            <AlertTitle className="line-clamp-none wrap-anywhere">
                <h2>{title}</h2>
            </AlertTitle>
            <AlertDescription className="min-w-0 wrap-anywhere">
                <p>{message.slice(0, 1024)}</p>
            </AlertDescription>
            {retry && (
                <AlertAction>
                    <components.Button type="button" variant="outline" onClick={retry}>
                        Retry
                    </components.Button>
                </AlertAction>
            )}
        </Alert>
    );
}

const initialization = z
    .object({
        session: z.string(),
        source: z.string(),
        params: parametersSchema,
        appearance: appearanceSchema,
        hash: z.string().max(MENU_HASH_MAX_LENGTH).default(''),
        navigationBaseUrl: z.url({ protocol: /^https?$/ })
    })
    .strict();

/** Admits source once, then accepts capabilities only over the transferred port. */
export function initialize(data: unknown, port: MessagePort): void {
    if (initialized) return;
    const parsed = initialization.safeParse(data);

    if (!parsed.success || parsed.data.session !== session) return;
    initialized = true;
    const mount = document.getElementById('view');

    if (!mount) {
        port.close();

        return;
    }

    // Scope requests and cache state to this admitted sandbox's lifetime.
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    let closed = false;

    const pending = new PendingRequests<ViewData>('Solution request timed out');
    let hash = parsed.data.hash;
    const menuListeners = new Set<() => void>();
    let urlSnapshot: { search: string; keys: readonly string[] } = { search: '', keys: [] };
    const urlListeners = new Set<() => void>();
    const subscriptions = new Map<string, number>();

    function updateUrlState(next: typeof urlSnapshot): void {
        if (
            next.search === urlSnapshot.search &&
            next.keys.length === urlSnapshot.keys.length &&
            next.keys.every((key, index) => key === urlSnapshot.keys[index])
        )
            return;
        urlSnapshot = next;
        for (const notify of urlListeners) notify();
    }

    function subscribeUrlKey(key: string): () => void {
        const command = urlSubscriptionSchema.safeParse({
            type: 'url-subscribe',
            keys: [...new Set([...subscriptions.keys(), key])]
        });
        if (!command.success) return () => {};
        const count = subscriptions.get(key) ?? 0;
        subscriptions.set(key, count + 1);
        if (count === 0) port.postMessage(command.data);
        return () => {
            const count = subscriptions.get(key) ?? 0;
            if (count > 1) subscriptions.set(key, count - 1);
            else {
                subscriptions.delete(key);
                port.postMessage({ type: 'url-subscribe', keys: [...subscriptions.keys()] });
            }
        };
    }

    function selectUrlKey(key: string, value: string | null): void {
        const command = urlSelectionSchema.safeParse({ type: 'url-select', key, value });
        if (!command.success || !subscriptions.has(key)) return;
        const params = new URLSearchParams(urlSnapshot.search);
        if (params.get(key) === value) return;
        if (value === null) params.delete(key);
        else params.set(key, value);
        updateUrlState({ ...urlSnapshot, search: params.toString() });
        port.postMessage(command.data);
    }

    function MenuNavigationProvider({ children }: { children: React.ReactNode }) {
        const currentHash = React.useSyncExternalStore(
            (notify) => {
                menuListeners.add(notify);
                return () => menuListeners.delete(notify);
            },
            () => hash
        );

        return (
            <MenuNavigationContext
                value={{
                    hash: currentHash,
                    select: (slug) => {
                        const command = menuSelectionSchema.safeParse({ type: 'menu', slug });
                        if (!command.success) return;
                        const nextHash = `#${command.data.slug}`;
                        if (hash === nextHash) return;
                        hash = nextHash;
                        for (const notify of menuListeners) notify();
                        port.postMessage(command.data);
                    }
                }}
            >
                {children}
            </MenuNavigationContext>
        );
    }

    function UrlStateProvider({ children }: { children: React.ReactNode }) {
        const currentUrl = React.useSyncExternalStore(
            (notify) => {
                urlListeners.add(notify);
                return () => urlListeners.delete(notify);
            },
            () => urlSnapshot
        );

        return (
            <UrlStateContext value={{ ...currentUrl, subscribe: subscribeUrlKey, select: selectUrlKey }}>
                {children}
            </UrlStateContext>
        );
    }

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
            const value = entry[1];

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
        const name = filename.replace(/[/\\\p{Cc}]/gu, '_').slice(0, 256) || 'attachment';
        const command = downloadSchema.omit({ id: true }).parse({ type: 'download', path, filename: name });
        await pending.request((id) => port.postMessage({ ...command, id }));
    }

    /** Requests scoped Solution navigation. */
    function navigate(path: string): void {
        port.postMessage({ type: 'navigate', path });
    }

    port.onmessage = (reply: MessageEvent<unknown>) => {
        const message = runtimeMessageSchema.safeParse(reply.data);
        if (!message.success || closed) return;
        const data = message.data;
        // Appearance updates are separate from replies to pending Solution operations.
        if ('type' in data) {
            if (data.type === 'modal-layout') {
                const bounds = data.bounds;
                mount.style.position = bounds ? 'relative' : '';
                mount.style.left = bounds ? `${bounds.x}px` : '';
                mount.style.top = bounds ? `${bounds.y}px` : '';
                mount.style.width = bounds ? `${bounds.width}px` : '';
                return;
            }
            if (data.type === 'menu') {
                if (hash !== data.hash) {
                    hash = data.hash;
                    for (const notify of menuListeners) notify();
                }
                return;
            }
            if (data.type === 'url-state') {
                updateUrlState({ search: data.search, keys: data.keys });
                return;
            }
            renderAppearance(data.appearance);

            return;
        }

        const waiter = pending.take(data.id);

        if (!waiter) return;

        if (data.ok) {
            waiter.resolve(data.data);
        } else {
            // Preserve host notification ownership when this failure reaches a form or other workflow.
            waiter.reject(new ReportedError(data.error));
        }
    };

    const root = createRoot(mount);
    let modalDepth = 0;

    /** Report modal presence without granting the sandbox control over host geometry or styles. */
    function modalActivity(open: boolean): void {
        if (closed) return;
        const wasOpen = modalDepth > 0;
        modalDepth += open ? 1 : -1;
        const isOpen = modalDepth > 0;

        if (wasOpen !== isOpen) port.postMessage({ type: 'modal', open: isOpen });
    }

    // Report natural content height, including async data and wrapping, over the private channel.
    const observer = new ResizeObserver(() => {
        port.postMessage({
            type: 'resize',
            height: Math.min(1_000_000, Math.max(1, Math.ceil(mount.getBoundingClientRect().height)))
        });
    });

    observer.observe(mount);

    // Release all resources acquired by this initialized sandbox in one teardown.
    window.addEventListener(
        'pagehide',
        () => {
            port.postMessage({ type: 'modal', open: false });
            closed = true;
            observer.disconnect();
            pending.dispose(new Error('View closed'));
            root.unmount();
            client.clear();
            port.close();
        },
        { once: true }
    );

    let content: React.ReactNode;

    // Compilation and evaluation happen only in the sandbox, never in the Platform module graph.
    try {
        const View = compileView(parsed.data.source);
        const params = Object.freeze(parsed.data.params);
        content = (
            <QueryClientProvider client={client}>
                <QueryErrorResetBoundary>
                    {({ reset }) => (
                        <ErrorBoundary
                            onReset={reset}
                            fallbackRender={({ error, resetErrorBoundary }) => (
                                <ViewFailure
                                    title="View could not be loaded"
                                    message={
                                        error instanceof Error ? error.message : 'An unexpected View error occurred.'
                                    }
                                    retry={resetErrorBoundary}
                                />
                            )}
                        >
                            <React.Suspense
                                fallback={
                                    <div className="grid min-h-dvh w-full place-items-center">
                                        <Spinner aria-label="Loading View" className="motion-reduce:animate-none" />
                                    </div>
                                }
                            >
                                <LinkNavigationContext
                                    value={{ baseUrl: parsed.data.navigationBaseUrl, navigate, download }}
                                >
                                    <UrlStateProvider>
                                        <MenuNavigationProvider>
                                            <DialogActivityContext value={modalActivity}>
                                                <RequestContext value={request}>
                                                    <ConfirmationProvider>
                                                        <View params={params} />
                                                    </ConfirmationProvider>
                                                </RequestContext>
                                            </DialogActivityContext>
                                        </MenuNavigationProvider>
                                    </UrlStateProvider>
                                </LinkNavigationContext>
                            </React.Suspense>
                        </ErrorBoundary>
                    )}
                </QueryErrorResetBoundary>
            </QueryClientProvider>
        );
    } catch (error) {
        // Compilation diagnostics belong to the authored source, not privileged host state.
        content = (
            <ViewFailure
                title="View compilation failed"
                message={
                    error instanceof Error ? error.message : 'Export a default JSX component without package imports.'
                }
            />
        );
    }

    /** Updates document appearance without reconciling or remounting the authored View. */
    function renderAppearance(appearance: Appearance) {
        document.documentElement.dataset.themeScope = 'stone';

        // An absent override lets color-scheme and dark utilities follow the live system preference.
        if (appearance.theme === 'system') delete document.documentElement.dataset.theme;
        else document.documentElement.dataset.theme = appearance.theme;
    }

    // Start from the handshake, then receive live preferences over the private port.
    renderAppearance(parsed.data.appearance);
    root.render(
        <section className="min-h-full min-w-0 p-0" aria-label="Solution View">
            {content}
        </section>
    );
}
