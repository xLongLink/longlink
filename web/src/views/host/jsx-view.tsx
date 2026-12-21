import * as host from '@/views/host';
import { useApiError } from '@/lib/errors';
import { useModalFrame } from './use-modal-frame';
import type { Appearance } from '@/lib/appearance';
import type { ViewRuntime } from '@/views/manifest';
import { useLocation, useNavigate } from 'react-router';
import { resolveScopedNavigationUrl } from '@/views/url';
import { PageError, PageLoading } from '@/components/ui/utils';
import { AppearanceContext } from '@/lib/hooks/use-appearance';
import { useContext, useEffect, useRef, useState } from 'react';
import { createModuleLoader, type ViewKernel } from '@/views/host/assets';
import {
    type RequestCommand,
    type DownloadCommand,
    commandSchema,
    moduleMessageSchema,
    MENU_HASH_MAX_LENGTH
} from '@/views/protocol';

const BOOTSTRAP_TIMEOUT_MS = 10_000;

/** Exposes only keys explicitly declared by this sandbox. */
function urlState(search: string, keys: readonly string[]) {
    const source = new URLSearchParams(search);
    const selected = new URLSearchParams();
    for (const key of keys) {
        const value = source.get(key);
        if (value !== null && value.length <= 8192) selected.set(key, value);
    }
    return { type: 'url-state', keys, search: selected.toString() };
}

/** Renders Solution code only in a credential-free, opaque-origin sandbox. */
export function JsxView({
    source,
    params,
    requestBaseUrl,
    navigationBaseUrl,
    runtime,
    kernel
}: {
    source: string;
    params: Record<string, string>;
    requestBaseUrl: string;
    navigationBaseUrl: string;
    runtime: ViewRuntime;
    kernel: ViewKernel;
}) {
    const { theme } = useContext(AppearanceContext);
    const currentAppearance = useRef<Appearance>({ theme });
    const viewPort = useRef<MessagePort | null>(null);
    const urlKeys = useRef<readonly string[]>([]);
    const navigate = useNavigate();
    const location = useLocation();
    const currentLocation = useRef(location);
    const reportError = useApiError();
    const [height, setHeight] = useState(1);
    const [modalOpen, setModalOpen] = useState(false);

    const frame = useModalFrame(modalOpen, viewPort);

    const [bootstrapState, setBootstrapState] = useState<
        | { status: 'preparing' }
        | { status: 'prepared'; document: string }
        | { status: 'failed'; stage: keyof typeof host.STARTUP_FAILURES }
    >({ status: 'preparing' });

    const parameters = JSON.stringify(params);

    useEffect(() => {
        currentLocation.current = location;
        viewPort.current?.postMessage({
            type: 'menu',
            hash: location.hash.length <= MENU_HASH_MAX_LENGTH ? location.hash : ''
        });
        viewPort.current?.postMessage(urlState(location.search, urlKeys.current));
    }, [location]);

    // Update the mounted View without replacing its document or losing authored state.
    useEffect(() => {
        currentAppearance.current = { theme };
        viewPort.current?.postMessage({ type: 'appearance', appearance: currentAppearance.current });
    }, [theme]);

    useEffect(() => {
        const { script, styles } = kernel;
        const controller = new AbortController();
        const channel = new MessageChannel();
        const assets = new MessageChannel();
        const session = crypto.randomUUID();
        const pending = new Set<number>();
        urlKeys.current = [];
        let handshakeTimer = 0;

        /** Revokes the attempt's capabilities and startup deadline on failure or unmount. */
        function dispose(): void {
            controller.abort();
            setModalOpen(false);
            clearTimeout(handshakeTimer);
            window.removeEventListener('message', ready);

            if (viewPort.current === channel.port1) viewPort.current = null;
            channel.port1.close();
            channel.port2.close();
            assets.port1.close();
            assets.port2.close();
        }

        /** Reports startup failure only while this attempt still owns the mounted frame. */
        function fail(stage: keyof typeof host.STARTUP_FAILURES, errorType = 'Error'): void {
            if (controller.signal.aborted) return;
            dispose();

            // Keep technical diagnostics local to development without exposing exception messages or payloads.
            const development = Boolean(import.meta.env?.DEV);
            if (development) console.error('View startup failed:', stage, errorType);
            setBootstrapState({ status: 'failed', stage });
        }

        /** Connects only this sandbox instance; subsequent window messages have no capabilities. */
        function ready(event: MessageEvent<unknown>): void {
            if (controller.signal.aborted) return;

            const target = frame.current?.contentWindow;
            if (!target || event.source !== target || event.origin !== 'null') return;

            if (event.data !== session) return;
            window.removeEventListener('message', ready);

            // A failed capability transfer is a startup failure, not a connected runtime.
            try {
                target.postMessage(
                    {
                        session,
                        source,
                        params: JSON.parse(parameters) as unknown,
                        navigationBaseUrl: new URL(navigationBaseUrl, window.location.origin).href,
                        appearance: currentAppearance.current,
                        hash:
                            currentLocation.current.hash.length <= MENU_HASH_MAX_LENGTH
                                ? currentLocation.current.hash
                                : ''
                    },
                    '*',
                    [channel.port2, assets.port2]
                );
                viewPort.current = channel.port1;

                clearTimeout(handshakeTimer);
            } catch (error) {
                fail('transfer', error instanceof Error ? error.name : 'Error');
            }
        }

        // Authenticate the bootstrap by its WindowProxy and fresh session before transferring a private port.
        window.addEventListener('message', ready);

        const loadModule = createModuleLoader(
            { base: requestBaseUrl, runtime, signal: controller.signal },
            kernel.modules
        );
        listen(assets.port1, controller.signal, async (event: MessageEvent<unknown>) => {
            if (controller.signal.aborted) return;
            const parsed = moduleMessageSchema.safeParse(event.data);
            if (!parsed.success || 'type' in parsed.data) {
                fail('assets');
                return;
            }

            const { id, path } = parsed.data;
            try {
                const text = await loadModule(path);
                if (!controller.signal.aborted) assets.port1.postMessage({ id, source: text });
            } catch {
                if (!controller.signal.aborted) assets.port1.postMessage({ id, error: 'Solution module unavailable' });
            }
        });

        async function execute(command: RequestCommand | DownloadCommand) {
            if (pending.has(command.id)) return;

            pending.add(command.id);

            // The frame chooses a Solution-relative operation, never URLs or fetch options.
            try {
                const data =
                    command.type === 'download'
                        ? await host.download(requestBaseUrl, command, controller.signal)
                        : await host.request(requestBaseUrl, command, controller.signal);

                if (!controller.signal.aborted) channel.port1.postMessage({ id: command.id, ok: true, data });
            } catch (error) {
                const failure = host.requestError(error);

                if (controller.signal.aborted) return;

                reportError(failure);
                channel.port1.postMessage({ id: command.id, ok: false, error: failure.message });
            } finally {
                pending.delete(command.id);
            }
        }

        async function selectMenu(slug: string) {
            const { current } = currentLocation;
            const hash = `#${slug}`;
            if (current.hash === hash) return;
            currentLocation.current = { ...current, hash };
            await navigate(`${current.pathname}${current.search}${hash}`, { preventScrollReset: true });
        }

        async function selectUrlKey(key: string, value: string | null) {
            if (!urlKeys.current.includes(key)) return;
            const { current } = currentLocation;
            const url = new URL(`${current.pathname}${current.search}${current.hash}`, window.location.origin);
            if (url.searchParams.get(key) === value) return;
            if (value === null) url.searchParams.delete(key);
            else url.searchParams.set(key, value);
            currentLocation.current = { ...current, search: url.search };
            await navigate(`${url.pathname}${url.search}${url.hash}`, { preventScrollReset: true });
        }

        async function navigateWithinSolution(path: string) {
            try {
                const destination = resolveScopedNavigationUrl(navigationBaseUrl, path);
                if (destination) await navigate(destination);
            } catch {
                // Invalid navigation does not acquire any host capability.
            }
        }

        listen(channel.port1, controller.signal, async (event: MessageEvent<unknown>) => {
            if (controller.signal.aborted) return;
            const parsed = commandSchema.safeParse(event.data);
            if (!parsed.success) return;
            const command = parsed.data;

            switch (command.type) {
                case 'menu': {
                    await selectMenu(command.slug);
                    return;
                }
                case 'url-subscribe': {
                    urlKeys.current = [...new Set(command.keys)];
                    channel.port1.postMessage(urlState(currentLocation.current.search, urlKeys.current));
                    return;
                }
                case 'url-select': {
                    await selectUrlKey(command.key, command.value);
                    return;
                }
                case 'resize': {
                    setHeight(command.height);
                    return;
                }
                case 'modal': {
                    setModalOpen(command.open);
                    return;
                }
                case 'navigate': {
                    await navigateWithinSolution(command.path);
                    return;
                }
                case 'download':
                case 'request': {
                    await execute(command);
                }
            }
        });

        /** Confines runtime assets to the sandbox; View source is transferred as data, never interpolated into HTML. */
        async function bootstrap(): Promise<void> {
            try {
                const code = `window.__VIEW_SESSION__=${JSON.stringify(session)};\n${script}`.replaceAll(
                    /<\/[sS][cC][rR][iI][pP][tT]/gu,
                    String.raw`<\/script`
                );

                const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code));
                const hash = btoa(String.fromCharCode(...new Uint8Array(digest)));
                // Bundle map and PDF workers locally; external requests remain limited to CARTO assets.
                const mapSources = 'https://basemaps.cartocdn.com https://tiles.basemaps.cartocdn.com';
                const policy = `default-src 'none'; script-src 'sha256-${hash}' 'unsafe-eval' blob:; style-src 'unsafe-inline'; img-src data: blob: ${mapSources}; media-src blob:; font-src data: blob:; connect-src data: ${mapSources}; frame-src 'none'; worker-src data:; object-src 'none'; base-uri 'none'; form-action 'none'`;

                if (!controller.signal.aborted) {
                    // A blocked bootstrap script must surface an error instead of leaving a blank frame.
                    handshakeTimer = window.setTimeout(() => fail('readiness'), BOOTSTRAP_TIMEOUT_MS);
                    const appearance = currentAppearance.current;
                    const mode = appearance.theme === 'system' ? '' : ` data-theme="${appearance.theme}"`;
                    const document = `<!doctype html><html class="overflow-hidden [scrollbar-gutter:auto]"${mode}><head><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="referrer" content="no-referrer"><style>${styles.replaceAll(/<\/[sS][tT][yY][lL][eE]/gu, String.raw`<\/style`)}</style></head><body class="overflow-hidden bg-transparent text-foreground"><main id="view"></main><script>${code}</script></body></html>`;

                    // Keep startup failure latched until the route owner mounts a fresh View.
                    setBootstrapState((current) =>
                        current.status === 'failed' ? current : { status: 'prepared', document }
                    );
                }
            } catch {
                fail('preparation');
            }
        }

        void bootstrap();

        // Replacing or unmounting a View revokes its channel and cancels every outstanding operation.
        return dispose;
    }, [source, parameters, requestBaseUrl, navigationBaseUrl, navigate, reportError, kernel, runtime, frame]);

    if (bootstrapState.status === 'failed')
        return <PageError title="Unable to load this View" description={host.STARTUP_FAILURES[bootstrapState.stage]} />;

    // Keep document preparation visible before mounting the sandbox.
    if (bootstrapState.status === 'preparing') return <PageLoading label="Preparing View" />;

    return (
        <div className="relative flex min-h-(--page-content-height) flex-col" style={{ height }}>
            <iframe
                ref={frame}
                title="Solution View"
                // Open native links without passing sandbox restrictions to their destinations; the View stays isolated.
                sandbox="allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox"
                referrerPolicy="no-referrer"
                srcDoc={bootstrapState.document}
                popover={modalOpen ? 'manual' : undefined}
                className={
                    modalOpen
                        ? 'fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none border-0 bg-transparent p-0'
                        : 'block h-full w-full flex-1 shrink-0 border-0 bg-transparent'
                }
            />
        </div>
    );
}

function listen(port: MessagePort, signal: AbortSignal, handle: (event: MessageEvent<unknown>) => Promise<void>) {
    function receive(event: MessageEvent<unknown>) {
        void handle(event);
    }

    port.addEventListener('message', receive);
    signal.addEventListener('abort', () => port.removeEventListener('message', receive), { once: true });
    port.start();
}
