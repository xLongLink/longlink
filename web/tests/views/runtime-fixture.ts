import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { act } from 'react';

let runtimeSequence = 0;

// Happy DOM events cannot be dispatched on Bun's native message ports.
async function portEventConstructor() {
    const channel = new MessageChannel();
    const ready = Promise.withResolvers<MessageEvent>();
    channel.port1.addEventListener('message', ready.resolve, { once: true });
    channel.port1.start();
    channel.port2.postMessage(null);
    const { constructor: EventClass } = await ready.promise;
    channel.port1.close();
    channel.port2.close();
    if (!isMessageEvent(EventClass)) throw new Error('Expected a native MessageEvent');
    return EventClass;
}

function isMessageEvent(value: unknown): value is typeof MessageEvent {
    return typeof value === 'function' && value.name === 'MessageEvent';
}

const PortMessageEvent = await portEventConstructor();

function isRuntime(runtime: unknown): runtime is typeof import('@/views/runtime') {
    return (
        runtime !== null &&
        typeof runtime === 'object' &&
        'initialize' in runtime &&
        typeof runtime.initialize === 'function'
    );
}

async function loadRuntime(url: string) {
    const runtime: unknown = await import(url);
    if (!isRuntime(runtime)) throw new Error('Missing runtime initializer');
    return runtime.initialize;
}

function runtimeMount() {
    const mount = document.createElement('div');
    mount.id = 'view';
    document.body.append(mount);
    return mount;
}

export function runtimeSession(session: string) {
    const previousSession = window.__VIEW_SESSION__;
    const previousTheme = document.documentElement.dataset.theme;
    window.__VIEW_SESSION__ = session;
    const mount = runtimeMount();
    const channel = new MessageChannel();
    return {
        mount,
        channel,
        async initialize(url: string, source: string, hash?: string) {
            const initialize = await loadRuntime(url);
            await initialize(
                {
                    source,
                    hash,
                    session,
                    params: {},
                    navigationBaseUrl: 'https://platform.example/',
                    appearance: { theme: 'light' }
                },
                channel.port1
            );
        },
        listen(handler: (event: MessageEvent<unknown>) => void) {
            channel.port2.addEventListener('message', handler);
            channel.port2.start();
        },
        send(data: unknown) {
            channel.port1.dispatchEvent(new PortMessageEvent('message', { data }));
        },

        [Symbol.dispose]() {
            const previous = Object.getOwnPropertyDescriptor(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
            Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', {
                configurable: true,
                writable: true,
                value: true
            });
            try {
                act(() => {
                    window.dispatchEvent(new Event('pagehide'));
                });
            } finally {
                if (previous) Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', previous);
                else Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
            }
            channel.port1.close();
            channel.port2.close();
            mount.remove();
            window.__VIEW_SESSION__ = previousSession;

            if (previousTheme === undefined) delete document.documentElement.dataset.theme;
            else document.documentElement.dataset.theme = previousTheme;
        }
    };
}

export async function initializeRuntime(source: string, hash = '') {
    const runtime = runtimeSession('appearance-test-session');
    try {
        const runtimeUrl = pathToFileURL(path.resolve(import.meta.dirname, '../../src/views/runtime.tsx'));
        runtimeSequence += 1;
        runtimeUrl.searchParams.set('fixture', String(runtimeSequence));
        await runtime.initialize(runtimeUrl.href, source, hash);
        return runtime;
    } catch (error) {
        runtime[Symbol.dispose]();
        throw error;
    }
}
