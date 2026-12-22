import { noop } from 'es-toolkit';
import { type ReactNode, useSyncExternalStore } from 'react';

import { MenuNavigationContext, UrlStateContext } from './capabilities';
import { menuSelectionSchema, urlSelectionSchema, urlSubscriptionSchema } from './protocol';

function createStore<T>(initial: T) {
    let snapshot = initial;
    const listeners = new Set<() => void>();
    return {
        getSnapshot: () => snapshot,
        subscribe: (notify: () => void) => {
            listeners.add(notify);
            return () => {
                listeners.delete(notify);
            };
        },
        update: (next: T) => {
            if (Object.is(snapshot, next)) return;
            snapshot = next;
            for (const notify of listeners) notify();
        }
    };
}

export function createMenuNavigation(port: MessagePort, initialHash: string) {
    const store = createStore(initialHash);

    function select(slug: string) {
        const command = menuSelectionSchema.safeParse({ type: 'menu', slug });
        if (!command.success) return;
        const hash = `#${command.data.slug}`;
        if (hash === store.getSnapshot()) return;
        store.update(hash);
        port.postMessage(command.data);
    }

    function Provider({ children }: { children: ReactNode }) {
        const hash = useSyncExternalStore(store.subscribe, store.getSnapshot);
        return <MenuNavigationContext value={{ hash, select }}>{children}</MenuNavigationContext>;
    }

    return { Provider, update: store.update };
}

interface UrlSnapshot {
    search: string;
    keys: readonly string[];
}

function urlSubscriptions(port: MessagePort) {
    const subscriptions = new Map<string, number>();

    function subscribe(key: string) {
        const count = subscriptions.get(key) ?? 0;
        if (count === 0) {
            const command = urlSubscriptionSchema.safeParse({
                type: 'url-subscribe',
                keys: [...subscriptions.keys(), key]
            });
            if (!command.success) return noop;
            port.postMessage(command.data);
        }
        subscriptions.set(key, count + 1);

        return () => {
            const remaining = subscriptions.get(key) ?? 0;
            if (remaining > 1) {
                subscriptions.set(key, remaining - 1);
                return;
            }
            subscriptions.delete(key);
            port.postMessage({ type: 'url-subscribe', keys: [...subscriptions.keys()] });
        };
    }

    return { subscriptions, subscribe };
}

export function createUrlState(port: MessagePort) {
    const store = createStore<UrlSnapshot>({ search: '', keys: [] });
    const { subscriptions, subscribe } = urlSubscriptions(port);

    function update({ search, keys }: UrlSnapshot) {
        const current = store.getSnapshot();
        const sameKeys = keys.length === current.keys.length && keys.every((key, index) => key === current.keys[index]);
        if (search === current.search && sameKeys) return;
        store.update({ search, keys });
    }

    function select(key: string, value: string | null) {
        if (!subscriptions.has(key)) return;
        const command = urlSelectionSchema.safeParse({ type: 'url-select', key, value });
        if (!command.success) return;
        const current = store.getSnapshot();
        const params = new URLSearchParams(current.search);
        if (params.get(key) === value) return;
        if (value === null) params.delete(key);
        else params.set(key, value);
        update({ search: params.toString(), keys: current.keys });
        port.postMessage(command.data);
    }

    function Provider({ children }: { children: ReactNode }) {
        const state = useSyncExternalStore(store.subscribe, store.getSnapshot);
        return <UrlStateContext value={{ ...state, subscribe, select }}>{children}</UrlStateContext>;
    }

    return { Provider, update };
}
