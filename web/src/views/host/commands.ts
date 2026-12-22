import * as host from '@/views/host';
import { commandSchema, type DownloadCommand, moduleMessageSchema, type RequestCommand } from '@/views/protocol';
import { resolveScopedNavigationUrl } from '@/views/url';

import { createModuleLoader } from './assets';
import type { Session } from './sandbox';

/** Exposes only keys explicitly declared by this sandbox. */
export function urlState(search: string, keys: readonly string[]) {
    const source = new URLSearchParams(search);
    const selected = new URLSearchParams();
    for (const key of keys) {
        const value = source.get(key);
        if (value !== null && value.length <= 8192) selected.set(key, value);
    }
    return { type: 'url-state', keys, search: selected.toString() };
}

function listen(port: MessagePort, signal: AbortSignal, handle: (event: MessageEvent<unknown>) => Promise<void>) {
    function receive(event: MessageEvent<unknown>) {
        void handle(event);
    }

    port.addEventListener('message', receive);
    signal.addEventListener('abort', () => port.removeEventListener('message', receive), { once: true });
    port.start();
}

export function serveAssets(session: Session, fail: () => void) {
    const {
        assets,
        controller,
        options: { requestBaseUrl, runtime, kernel }
    } = session;
    const loadModule = createModuleLoader({ base: requestBaseUrl, runtime, signal: controller.signal }, kernel.modules);
    listen(assets.port1, controller.signal, async (event: MessageEvent<unknown>) => {
        if (controller.signal.aborted) return;
        const parsed = moduleMessageSchema.safeParse(event.data);
        if (!parsed.success || 'type' in parsed.data) {
            fail();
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
}

function requestHandler({ controller, channel, options: { requestBaseUrl, reportError } }: Session) {
    const pending = new Set<number>();
    return async function execute(command: RequestCommand | DownloadCommand) {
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
    };
}

function navigationHandlers({ channel, options: { currentLocation, urlKeys, navigate, navigationBaseUrl } }: Session) {
    function subscribe(keys: readonly string[]) {
        urlKeys.current = [...new Set(keys)];
        channel.port1.postMessage(urlState(currentLocation.current.search, urlKeys.current));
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

    return { subscribe, selectMenu, selectUrlKey, navigateWithinSolution };
}

export function serveCommands(session: Session) {
    const {
        channel,
        controller,
        options: { setHeight, setModalOpen }
    } = session;
    const execute = requestHandler(session);
    const { subscribe, selectMenu, selectUrlKey, navigateWithinSolution } = navigationHandlers(session);

    type Command = ReturnType<typeof commandSchema.parse>;

    async function dispatch(command: Exclude<Command, { type: 'resize' | 'modal' }>) {
        switch (command.type) {
            case 'menu': {
                return await selectMenu(command.slug);
            }
            case 'url-subscribe': {
                return subscribe(command.keys);
            }
            case 'url-select': {
                return await selectUrlKey(command.key, command.value);
            }
            case 'navigate': {
                return await navigateWithinSolution(command.path);
            }
            case 'download':
            case 'request': {
                return await execute(command);
            }
            default: {
                throw new Error('Unknown View command');
            }
        }
    }

    listen(channel.port1, controller.signal, async (event: MessageEvent<unknown>) => {
        if (controller.signal.aborted) return;
        const parsed = commandSchema.safeParse(event.data);
        if (!parsed.success) return;
        const command = parsed.data;
        if (command.type === 'resize') setHeight(command.height);
        else if (command.type === 'modal') setModalOpen(command.open);
        else await dispatch(command);
    });
}
