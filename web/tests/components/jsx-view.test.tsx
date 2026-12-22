// @vitest-environment happy-dom
import { noop } from 'es-toolkit';
import { act } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { expect, it, vi } from 'vitest';

import { ApiErrorContext } from '@/lib/errors';
import { JsxView } from '@/views/host/jsx-view';

import { withMounted } from '../render';
import { connectFrame, prepareFrame } from './sandbox-fixture';

function observeChannels() {
    const NativeMessageChannel = globalThis.MessageChannel;
    const channels: MessageChannel[] = [];
    const closed: { mockRestore: () => void }[] = [];
    const messageChannel = vi.spyOn(globalThis, 'MessageChannel').mockImplementation(
        class extends NativeMessageChannel {
            public constructor() {
                super();
                channels.push(this);
                closed.push(vi.spyOn(this.port1, 'close'), vi.spyOn(this.port2, 'close'));
            }
        }
    );
    return {
        channels,
        closed,
        [Symbol.dispose]() {
            messageChannel.mockRestore();
            for (const close of closed) close.mockRestore();
        }
    };
}

async function checkTransfer(
    mounted: HTMLElement,
    failTransfer: boolean,
    { channels, closed }: ReturnType<typeof observeChannels>
) {
    using frame = await prepareFrame(mounted, failTransfer);
    const calls = await frame.handshake();
    expect(channels).toHaveLength(2);
    expect(calls[0]?.[2]).toEqual(channels.map((channel) => channel.port2));

    if (failTransfer) {
        expect(mounted.querySelector('iframe')).toBeNull();
        expect(mounted.textContent).toContain('Unable to load this View');
        for (const close of closed) expect(close).toHaveBeenCalled();
    } else {
        for (const close of closed) expect(close).not.toHaveBeenCalled();
    }
}

it.each([false, true])('revokes allocated capabilities for failed transfer=%s', async (failTransfer) => {
    // Arrange
    const script = '/* Capability lifecycle bootstrap */';
    const modules = { 'entry.js': 'a'.repeat(64) };
    const version = 'a'.repeat(64);
    using observer = observeChannels();
    await withMounted(
        <ApiErrorContext value={vi.fn<() => void>()}>
            <JsxView
                source=""
                params={{}}
                requestBaseUrl="/proxy/"
                navigationBaseUrl="/"
                runtime={{ version, modules }}
                kernel={{ script, styles: '', modules: new Map() }}
            />
        </ApiErrorContext>,
        async (mounted) => await checkTransfer(mounted, failTransfer, observer)
    );

    for (const close of observer.closed) expect(close).toHaveBeenCalled();
});

it('navigates within the Solution', async () => {
    // Arrange
    const script = '/* Navigation bootstrap */';
    const version = 'a'.repeat(64);

    function Location() {
        return <output>{useLocation().pathname}</output>;
    }

    await withMounted(
        <ApiErrorContext value={vi.fn<() => void>()}>
            <JsxView
                source=""
                params={{}}
                requestBaseUrl="/proxy/"
                navigationBaseUrl="/solutions/orders/"
                runtime={{ version, modules: {} }}
                kernel={{ script, styles: '', modules: new Map() }}
            />
            <Location />
        </ApiErrorContext>,
        async (mounted) => {
            using frame = await prepareFrame(mounted);
            const { port } = await connectFrame(frame);
            // Act
            port.postMessage({ type: 'navigate', path: '/invoices' });

            // Assert
            await vi.waitFor(async () => {
                await act(async () => noop());
                expect(mounted.querySelector('output')?.textContent).toBe('/solutions/orders/invoices');
            });
        }
    );
});

function Navigation() {
    const location = useLocation();
    const navigate = useNavigate();
    return (
        <>
            <output>
                {location.pathname}
                {location.search}
                {location.hash}
            </output>
            <button
                type="button"
                onClick={() => {
                    void navigate(-1);
                }}
            >
                Back
            </button>
            <button
                type="button"
                onClick={() => {
                    void navigate(1);
                }}
            >
                Forward
            </button>
        </>
    );
}

async function observeHistory(mounted: HTMLElement, frame: Awaited<ReturnType<typeof prepareFrame>>) {
    const { port, calls } = await connectFrame(frame);
    expect(calls[0]?.[0]).toMatchObject({ hash: '#details' });
    expect(calls[0]?.[0]).not.toHaveProperty('search');
    const hashes: string[] = [];
    const states: { keys: string[]; search: string }[] = [];
    port.on('message', (message: { type: string; search: string; keys: string[]; hash: string }) => {
        if (message.type === 'menu') hashes.push(message.hash);
        if (message.type === 'url-state') states.push(message);
    });
    return { mounted, port, hashes, states };
}

type HistoryEvents = Awaited<ReturnType<typeof observeHistory>>;

async function subscribe({ port, states }: HistoryEvents) {
    // Act
    port.postMessage({ type: 'url-select', key: 'filter', value: 'private' });
    port.postMessage({ type: 'url-subscribe', keys: ['section', 'inventory'] });

    // Assert
    await vi.waitFor(() =>
        expect(states.at(-1)).toEqual({ type: 'url-state', keys: ['section', 'inventory'], search: 'section=overview' })
    );
    port.postMessage({ type: 'url-select', key: 'section', value: 'a'.repeat(8193) });
    port.postMessage({ type: 'url-select', key: 'section', value: 'bad', extra: true });
    port.postMessage({ type: 'url-subscribe', keys: ['filter&admin'] });
    port.postMessage({ type: 'url-subscribe', keys: ['section', 'inventory'] });
    await vi.waitFor(() => expect(states).toHaveLength(2));
    expect(states.at(-1)).toEqual({ type: 'url-state', keys: ['section', 'inventory'], search: 'section=overview' });
}

async function updateFilters({ mounted, port, states }: HistoryEvents) {
    port.postMessage({ type: 'url-select', key: 'section', value: 'activity' });
    await vi.waitFor(() =>
        expect(mounted.querySelector('output')?.textContent).toBe(
            '/solutions/orders/?filter=open&section=activity#details'
        )
    );
    port.postMessage({ type: 'url-select', key: 'inventory', value: '{"type":"group","rules":[]}' });
    await vi.waitFor(() =>
        expect(new URLSearchParams(states.at(-1)?.search).get('inventory')).toBe('{"type":"group","rules":[]}')
    );
    port.postMessage({ type: 'url-select', key: 'section', value: null });
    await vi.waitFor(() => expect(new URLSearchParams(states.at(-1)?.search).has('section')).toBe(false));
    expect(new URLSearchParams(states.at(-1)?.search).has('filter')).toBe(false);
    expect(mounted.querySelector('output')?.textContent).toContain('filter=open');
}

async function restoreFilters({ mounted, states }: HistoryEvents) {
    await act(async () => mounted.querySelectorAll('button')[0]?.click());
    await vi.waitFor(() => expect(new URLSearchParams(states.at(-1)?.search).get('section')).toBe('activity'));
    expect(new URLSearchParams(states.at(-1)?.search).get('inventory')).toBe('{"type":"group","rules":[]}');
    await act(async () => mounted.querySelectorAll('button')[0]?.click());
    await vi.waitFor(() => expect(new URLSearchParams(states.at(-1)?.search).has('inventory')).toBe(false));
    await act(async () => mounted.querySelectorAll('button')[1]?.click());
    await vi.waitFor(() =>
        expect(new URLSearchParams(states.at(-1)?.search).get('inventory')).toBe('{"type":"group","rules":[]}')
    );
}

async function changeMenu({ mounted, port, hashes }: HistoryEvents) {
    const previousUrl = mounted.querySelector('output')?.textContent;
    if (previousUrl === undefined || previousUrl === '') throw new Error('Expected current URL');
    port.postMessage({ type: 'menu', slug: '' });
    port.postMessage({ type: 'menu', slug: '../admin?filter=private' });
    port.postMessage({ type: 'menu', slug: 'a'.repeat(257) });
    port.postMessage({ type: 'menu', slug: 'approvals' });
    await vi.waitFor(() => {
        expect(mounted.querySelector('output')?.textContent).toBe(previousUrl.replace('#details', '#approvals'));
        expect(hashes.at(-1)).toBe('#approvals');
    });
    return previousUrl;
}

async function restoreMenu({ mounted, hashes }: HistoryEvents, previousUrl: string) {
    await act(async () => mounted.querySelectorAll('button')[0]?.click());
    await vi.waitFor(() => {
        expect(mounted.querySelector('output')?.textContent).toBe(previousUrl);
        expect(hashes.at(-1)).toBe('#details');
    });
    await act(async () => mounted.querySelectorAll('button')[1]?.click());
    await vi.waitFor(() => expect(hashes.at(-1)).toBe('#approvals'));
}

it('updates menu fragments and query keys independently and restores history over the same sandbox channel', async () => {
    // Arrange
    await withMounted(
        <ApiErrorContext value={vi.fn<() => void>()}>
            <JsxView
                source=""
                params={{}}
                requestBaseUrl="/proxy/"
                navigationBaseUrl="/solutions/orders/"
                runtime={{ version: 'a'.repeat(64), modules: {} }}
                kernel={{ script: '', styles: '', modules: new Map() }}
            />
            <Navigation />
        </ApiErrorContext>,
        async (mounted) => {
            using prepared = await prepareFrame(mounted);
            const history = await observeHistory(mounted, prepared);
            await subscribe(history);
            await updateFilters(history);
            await restoreFilters(history);
            const previousUrl = await changeMenu(history);
            await restoreMenu(history, previousUrl);
            expect(mounted.querySelector('iframe')).toBe(prepared.frame);
            expect(prepared.frame.srcdoc).toBe(prepared.document);
            expect(prepared.transfer).toHaveBeenCalledOnce();
        },
        { path: '/solutions/orders/?filter=open&section=overview#details' }
    );
});
