import type { Dispatch, RefObject, SetStateAction } from 'react';
import type { Location, NavigateFunction } from 'react-router';

import type { Appearance } from '@/lib/appearance';
import type { useApiError } from '@/lib/errors';
import type * as host from '@/views/host';
import type { ViewRuntime } from '@/views/manifest';
import { MENU_HASH_MAX_LENGTH } from '@/views/protocol';

import type { ViewKernel } from './assets';
import { serveAssets, serveCommands } from './commands';

const BOOTSTRAP_TIMEOUT_MS = 10_000;

export type BootstrapState =
    | { status: 'preparing' }
    | { status: 'prepared'; document: string }
    | { status: 'failed'; stage: keyof typeof host.STARTUP_FAILURES };

interface SandboxOptions {
    source: string;
    parameters: string;
    requestBaseUrl: string;
    navigationBaseUrl: string;
    runtime: ViewRuntime;
    kernel: ViewKernel;
    currentAppearance: RefObject<Appearance>;
    currentLocation: RefObject<Location>;
    urlKeys: RefObject<readonly string[]>;
    viewPort: RefObject<MessagePort | null>;
    frame: RefObject<HTMLIFrameElement | null>;
    reportError: ReturnType<typeof useApiError>;
    navigate: NavigateFunction;
    setHeight: (height: number) => void;
    setModalOpen: (open: boolean) => void;
    setBootstrapState: Dispatch<SetStateAction<BootstrapState>>;
}

export function reportStartupFailure(
    stage: keyof typeof host.STARTUP_FAILURES,
    errorType: string,
    logger: Pick<Console, 'error'> = console
) {
    // Keep technical diagnostics local to development without exposing exception messages or payloads.
    const development = Boolean(import.meta.env?.DEV);
    if (development) logger.error('View startup failed:', stage, errorType);
}

function createSession(options: SandboxOptions) {
    return {
        options,
        controller: new AbortController(),
        channel: new MessageChannel(),
        assets: new MessageChannel(),
        session: crypto.randomUUID(),
        handshakeTimer: 0
    };
}

export type Session = ReturnType<typeof createSession>;

function transfer(attempt: Session, target: Window) {
    const {
        session,
        channel,
        assets,
        options: { source, parameters, navigationBaseUrl, currentAppearance, currentLocation, viewPort }
    } = attempt;
    target.postMessage(
        {
            session,
            source,
            params: JSON.parse(parameters) as unknown,
            navigationBaseUrl: new URL(navigationBaseUrl, window.location.origin).href,
            appearance: currentAppearance.current,
            hash: currentLocation.current.hash.length <= MENU_HASH_MAX_LENGTH ? currentLocation.current.hash : ''
        },
        '*',
        [channel.port2, assets.port2]
    );
    viewPort.current = channel.port1;

    clearTimeout(attempt.handshakeTimer);
}

function handshake(attempt: Session) {
    const { controller, channel, assets, options } = attempt;
    const { setModalOpen, viewPort, setBootstrapState, frame } = options;

    /** Revokes the attempt's capabilities and startup deadline on failure or unmount. */
    function dispose(): void {
        controller.abort();
        setModalOpen(false);
        clearTimeout(attempt.handshakeTimer);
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

        reportStartupFailure(stage, errorType);
        setBootstrapState({ status: 'failed', stage });
    }

    /** Connects only this sandbox instance; subsequent window messages have no capabilities. */
    function ready(event: MessageEvent<unknown>): void {
        if (controller.signal.aborted) return;

        const target = frame.current?.contentWindow;
        if (!target || event.source !== target || event.origin !== 'null') return;

        if (event.data !== attempt.session) return;
        window.removeEventListener('message', ready);

        // A failed capability transfer is a startup failure, not a connected runtime.
        try {
            transfer(attempt, target);
        } catch (error) {
            fail('transfer', error instanceof Error ? error.name : 'Error');
        }
    }

    // Authenticate the bootstrap by its WindowProxy and fresh session before transferring a private port.
    window.addEventListener('message', ready);
    return { dispose, fail };
}

/** Confines runtime assets to the sandbox; View source is transferred as data, never interpolated into HTML. */
async function sandboxDocument({
    session,
    options: {
        kernel: { script, styles },
        currentAppearance
    }
}: Session) {
    const code = `window.__VIEW_SESSION__=${JSON.stringify(session)};\n${script}`.replaceAll(
        /<\/[sS][cC][rR][iI][pP][tT]/gu,
        String.raw`<\/script`
    );

    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code));
    const hash = btoa(String.fromCodePoint(...new Uint8Array(digest)));
    // Bundle map and PDF workers locally; external requests remain limited to CARTO assets.
    const mapSources = 'https://basemaps.cartocdn.com https://tiles.basemaps.cartocdn.com';
    const policy = `default-src 'none'; script-src 'sha256-${hash}' 'unsafe-eval' blob:; style-src 'unsafe-inline'; img-src data: blob: ${mapSources}; media-src blob:; font-src data: blob:; connect-src data: ${mapSources}; frame-src 'none'; worker-src data:; object-src 'none'; base-uri 'none'; form-action 'none'`;
    const appearance = currentAppearance.current;
    const mode = appearance.theme === 'system' ? '' : ` data-theme="${appearance.theme}"`;
    return `<!doctype html><html class="overflow-hidden [scrollbar-gutter:auto]"${mode}><head><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="referrer" content="no-referrer"><style>${styles.replaceAll(/<\/[sS][tT][yY][lL][eE]/gu, String.raw`<\/style`)}</style></head><body class="overflow-hidden bg-transparent text-foreground"><main id="view"></main><script>${code}</script></body></html>`;
}

async function bootstrap(attempt: Session, fail: (stage: keyof typeof host.STARTUP_FAILURES) => void) {
    const {
        controller,
        options: { setBootstrapState }
    } = attempt;
    try {
        const document = await sandboxDocument(attempt);
        if (!controller.signal.aborted) {
            // A blocked bootstrap script must surface an error instead of leaving a blank frame.
            attempt.handshakeTimer = window.setTimeout(() => fail('readiness'), BOOTSTRAP_TIMEOUT_MS);
            // Keep startup failure latched until the route owner mounts a fresh View.
            setBootstrapState((current) => (current.status === 'failed' ? current : { status: 'prepared', document }));
        }
    } catch {
        fail('preparation');
    }
}

export function startSession(options: SandboxOptions) {
    const attempt = createSession(options);
    options.urlKeys.current = [];
    const { dispose, fail } = handshake(attempt);
    serveAssets(attempt, () => fail('assets'));
    serveCommands(attempt);
    void bootstrap(attempt, fail);
    // Replacing or unmounting a View revokes its channel and cancels every outstanding operation.
    return dispose;
}
