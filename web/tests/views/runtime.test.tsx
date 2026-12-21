// @vitest-environment happy-dom
import { $ } from 'bun';
import { act } from 'react';
import path from 'node:path';
import { noop } from 'es-toolkit';
import { pathToFileURL } from 'node:url';
import * as timers from 'node:timers/promises';
import { commandSchema } from '@/views/protocol';
import { it, expect, vi, beforeAll } from 'vitest';
import userEvent from '@testing-library/user-event';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';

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

// Finish cold module loading before any test can replace the session.
beforeAll(async () => {
    const previousSession = window.__VIEW_SESSION__;
    window.__VIEW_SESSION__ = 'runtime-test-session';

    try {
        await import('@/views/runtime');
    } finally {
        window.__VIEW_SESSION__ = previousSession;
    }
}, 30_000);

it('ignores a mismatched session and releases an admitted port when its mount is absent', async () => {
    // Arrange
    const channel = new MessageChannel();
    const close = vi.spyOn(channel.port1, 'close');
    const { initialize } = await import('@/views/runtime');

    // Act
    try {
        const proof = {
            source: 'export default function View() { return null; }',
            params: {},
            navigationBaseUrl: 'https://platform.example/',
            appearance: { theme: 'system' }
        };

        initialize({ ...proof, session: 'wrong-session' }, channel.port1);
        initialize({ ...proof, session: 'runtime-test-session', params: { id: 42 } }, channel.port1);

        // Assert
        expect(close).not.toHaveBeenCalled();
        initialize({ ...proof, session: 'runtime-test-session' }, channel.port1);
        expect(close).toHaveBeenCalledOnce();
        initialize({ ...proof, session: 'runtime-test-session' }, channel.port1);
        expect(close).toHaveBeenCalledOnce();
    } finally {
        channel.port1.close();
        channel.port2.close();
        close.mockRestore();
    }
}, 30_000);

it('keeps native constructors accessible explicitly beside bare View components', async () => {
    // Arrange
    const source = `export default function View() {
        const values = new globalThis.Map([['label', 'Native constructors']]);
        const image = new globalThis.Image(24, 12);
        const text = new globalThis.Text(values.get('label'));
        const dimensions = z.object({ width: z.number(), height: z.number() }).parse(image);
        return <Text>{text.data}: {dimensions.width} × {dimensions.height}</Text>;
    }`;

    // Act
    const runtime = await initializeRuntime(source);

    try {
        // Assert
        await vi.waitFor(() => expect(runtime.mount.textContent).toBe('Native constructors: 24 × 12'));
    } finally {
        runtime.close();
    }
});

it('starts the emitted runtime, renders a host response, and releases pending work on teardown', async () => {
    // Arrange
    const cacheDirectory = path.resolve(import.meta.dirname, '../../node_modules/.cache');
    await mkdir(cacheDirectory, { recursive: true });
    const directory = await mkdtemp(path.join(cacheDirectory, 'longlink-views-'));
    const previousSession = window.__VIEW_SESSION__;
    const previousTheme = document.documentElement.dataset.theme;
    const mount = document.createElement('div');
    mount.id = 'view';
    document.body.append(mount);
    const channel = new MessageChannel();
    const settled = vi.fn<(event: Event) => void>();
    const unmounted = vi.fn<(event: Event) => void>();
    const requests: string[] = [];
    window.addEventListener('packaged-request-settled', settled);
    window.addEventListener('packaged-view-unmounted', unmounted);
    channel.port2.addEventListener('message', (event: MessageEvent<unknown>) => {
        const command = commandSchema.parse(event.data);
        if (command.type !== 'request') return;
        requests.push(command.path);
        if (command.path === '/api/orders') {
            channel.port2.postMessage({ id: command.id, ok: true, data: { name: 'Packaged order' } });
        }
    });
    channel.port2.start();

    try {
        await $`NODE_ENV=production bun run build:views ${directory}`
            .cwd(path.resolve(import.meta.dirname, '../..'))
            .quiet();
        window.__VIEW_SESSION__ = 'packaged-runtime-session';
        const initialize = await loadRuntime(pathToFileURL(path.join(directory, 'entry.js')).href);

        // Act
        initialize(
            {
                session: 'packaged-runtime-session',
                source: `export default function View() {
                const [data] = useApi('/api/orders');
                const form = useForm('/api/pending');
                useEffect(() => {
                    form.submit().catch(error => window.dispatchEvent(
                        new CustomEvent('packaged-request-settled', { detail: error.message })
                    ));
                    return () => window.dispatchEvent(new Event('packaged-view-unmounted'));
                }, []);
                return <Text>{data.name}</Text>;
            }`,
                params: {},
                navigationBaseUrl: 'https://platform.example/',
                appearance: { theme: 'light' }
            },
            channel.port1
        );

        // Assert
        await vi.waitFor(() => {
            expect(mount.textContent).toBe('Packaged order');
            expect(requests).toContain('/api/pending');
        });

        // Act
        window.dispatchEvent(new Event('pagehide'));

        // Assert
        await vi.waitFor(() =>
            expect(settled).toHaveBeenCalledWith(expect.objectContaining({ detail: 'View closed' }))
        );
        expect(unmounted).toHaveBeenCalledOnce();
        expect(mount.childNodes).toHaveLength(0);
    } finally {
        window.dispatchEvent(new Event('pagehide'));
        channel.port1.close();
        channel.port2.close();
        mount.remove();
        window.__VIEW_SESSION__ = previousSession;
        if (previousTheme === undefined) delete document.documentElement.dataset.theme;
        else document.documentElement.dataset.theme = previousTheme;
        window.removeEventListener('packaged-request-settled', settled);
        window.removeEventListener('packaged-view-unmounted', unmounted);
        await rm(directory, { recursive: true, force: true });
    }
}, 60_000);

it('loads gallery images concurrently with Solution-owned icons', async () => {
    // Arrange
    const runtime = await initializeRuntime(
        'export default function View() { return <><Icon icon="search" size="sm" />{Array.from({ length: 12 }, (_, index) => <Image key={index} src={\'/api/photos/\' + index} alt={\'Photo \' + index} />)}</>; }'
    );

    const requests: { id: number; path: string }[] = [];

    // Hold image responses until every request is in flight.
    runtime.listen((event) => {
        const command = commandSchema.parse(event.data);

        if (command.type !== 'request') return;
        requests.push(command);
    });

    try {
        // Assert
        await vi.waitFor(() => expect(requests).toHaveLength(12), { timeout: 10_000 });
        expect(new Set(requests.map((request) => request.path)).size).toBe(12);

        // Act
        for (const request of requests) {
            runtime.send({ id: request.id, ok: true, data: new Blob(['image'], { type: 'image/png' }) });
        }

        // Assert
        await vi.waitFor(() => expect(runtime.mount.querySelectorAll('img')).toHaveLength(12), { timeout: 10_000 });
        await vi.waitFor(() => expect(runtime.mount.querySelector('svg.lucide-search')).not.toBeNull());
        expect(runtime.mount.textContent).not.toContain('Photo unavailable');
    } finally {
        runtime.close();
    }
}, 30_000);

it('rejects an unfinished authored submission with View closed on pagehide before its deadline', async () => {
    // Arrange
    const runtime = await initializeRuntime(`export default function View() {
        const form = useForm('/api/pending');
        useEffect(() => {
            form.submit().then(
                () => window.dispatchEvent(new CustomEvent('pending-request-settled', { detail: 'Request completed' })),
                error => window.dispatchEvent(new CustomEvent('pending-request-settled', { detail: error.message }))
            );
        }, []);
        return <p role="status">Request pending</p>;
    }`);

    const close = vi.spyOn(runtime.channel.port1, 'close');
    const received = vi.fn();
    const settled = vi.fn<(event: Event) => void>();
    window.addEventListener('pending-request-settled', settled);
    runtime.listen((event) => {
        const command = commandSchema.parse(event.data);

        if (command.type === 'request') received(command);
    });

    try {
        // Act
        await vi.waitFor(() =>
            expect(received).toHaveBeenCalledExactlyOnceWith(
                expect.objectContaining({ type: 'request', path: '/api/pending', method: 'POST' })
            )
        );
        expect(runtime.mount.querySelector('[role="status"]')?.textContent).toBe('Request pending');
        expect(settled).not.toHaveBeenCalled();
        expect(close).not.toHaveBeenCalled();
        window.dispatchEvent(new Event('pagehide'));

        // Assert
        expect(close).toHaveBeenCalled();
        await vi.waitFor(
            () => expect(settled).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ detail: 'View closed' })),
            { timeout: 2000 }
        );
    } finally {
        runtime.close();
        close.mockRestore();
        window.removeEventListener('pending-request-settled', settled);
    }
}, 10_000);

it('rejects an upload that finishes reading after pagehide without sending it to the host', async () => {
    // Arrange
    const { promise: bytes, resolve: finishRead } = Promise.withResolvers<ArrayBuffer>();
    const read = vi.spyOn(File.prototype, 'arrayBuffer').mockReturnValue(bytes);
    const settled = vi.fn<(event: Event) => void>();
    window.addEventListener('upload-settled', settled);
    const runtime = await initializeRuntime(`export default function View() {
        const form = useForm('/api/upload');
        useEffect(() => {
            const data = new FormData();
            data.set('file', new File(['contents'], 'upload.txt'));
            form.submit(data).catch(error =>
                window.dispatchEvent(new CustomEvent('upload-settled', { detail: error.message }))
            );
        }, []);
        return <p>Uploading</p>;
    }`);
    const commands: unknown[] = [];
    runtime.listen((event) => {
        const command = commandSchema.parse(event.data);
        if (command.type === 'request') commands.push(command);
    });

    try {
        await vi.waitFor(() => expect(read).toHaveBeenCalled());

        // Act
        await act(async () => {
            window.dispatchEvent(new Event('pagehide'));
            finishRead(new ArrayBuffer(8));
        });

        // Assert
        await vi.waitFor(() =>
            expect(settled).toHaveBeenCalledWith(expect.objectContaining({ detail: 'View closed' }))
        );
        expect(commands).toEqual([]);
    } finally {
        runtime.close();
        read.mockRestore();
        window.removeEventListener('upload-settled', settled);
    }
});

it('shares scoped image and file bytes without colliding with JSON and refreshes only after successful writes', async () => {
    // Arrange
    let version = 1;
    let writes = 0;
    let images = 0;
    let reads = 0;
    const urls: string[] = [];
    const create = vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
        const url = `blob:photo-${urls.length + 1}`;
        urls.push(url);
        return url;
    });
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(noop);
    const runtime = await initializeRuntime(`export default function View() {
        const [data] = useApi('/api/photo');
        const form = useForm('/api/photo');
        return <>
            <p>Version {data.version}</p>
            <Image src="/api/photo" alt="First" />
            <Image src="/api/photo" alt="Second" />
            <FileViewer src="/api/photo" title="Attachment" />
            <Button variant="link" onClick={async () => { await form.submit(); }}>Update</Button>
        </>;
    }`);
    runtime.listen((event) => {
        const command = commandSchema.parse(event.data);
        if (command.type !== 'request') return;
        if (command.method === 'POST') {
            writes++;
            if (writes === 1) {
                runtime.send({ id: command.id, ok: false, error: 'Write unavailable' });
            } else {
                version++;
                runtime.send({ id: command.id, ok: true, data: null });
            }
        } else if (command.binary === true) {
            images++;
            runtime.send({ id: command.id, ok: true, data: new Blob([String(version)], { type: 'image/png' }) });
        } else {
            reads++;
            runtime.send({ id: command.id, ok: true, data: { version } });
        }
    });

    try {
        await vi.waitFor(() => expect(runtime.mount.querySelectorAll('img[src^="blob:"]')).toHaveLength(3));
        expect(images).toBe(1);
        expect(reads).toBe(1);
        const before = [...runtime.mount.querySelectorAll('img')].map((image) => image.getAttribute('src'));
        const update = runtime.mount.querySelector('button');
        if (!update) throw new Error('Expected update action');
        const user = userEvent.setup();

        // Act
        await user.click(update);
        await vi.waitFor(() => {
            expect(writes).toBe(1);
            expect(update.hasAttribute('aria-busy')).toBe(false);
        });

        // Assert
        expect(images).toBe(1);
        expect(reads).toBe(1);
        expect(runtime.mount.textContent).toContain('Version 1');
        expect([...runtime.mount.querySelectorAll('img')].map((image) => image.getAttribute('src'))).toEqual(before);
        await user.click(update);
        await vi.waitFor(() => {
            expect(images).toBe(2);
            expect(reads).toBe(2);
            expect(runtime.mount.textContent).toContain('Version 2');
            expect(runtime.mount.querySelectorAll('img')).toHaveLength(3);
            expect([...runtime.mount.querySelectorAll('img')].map((image) => image.getAttribute('src'))).not.toEqual(
                before
            );
        });
        expect(revoke.mock.calls.map(([url]) => url)).toEqual(expect.arrayContaining(before));
        expect(runtime.mount.querySelector('[aria-label="Attachment"] img')?.getAttribute('src')).not.toBe(before[2]);
        window.dispatchEvent(new Event('pagehide'));
        expect(revoke).toHaveBeenCalledTimes(urls.length);
        expect(new Set(revoke.mock.calls.map(([url]) => url))).toEqual(new Set(urls));
    } finally {
        runtime.close();
        create.mockRestore();
        revoke.mockRestore();
    }
});

it('rejects non-Blob binary replies before they reach file renderers', async () => {
    // Arrange
    const create = vi.spyOn(URL, 'createObjectURL');
    const runtime = await initializeRuntime(`export default function View() {
        return <><Image src="/api/photo" alt="Photo" /><FileViewer src="/api/report" title="Report" /></>;
    }`);
    const requests: string[] = [];
    runtime.listen((event) => {
        const command = commandSchema.parse(event.data);
        if (command.type !== 'request') return;
        requests.push(command.path);
        runtime.send({ id: command.id, ok: true, data: { type: 'image/png', size: 5 } });
    });

    try {
        // Act and assert
        await vi.waitFor(() => {
            expect(requests).toEqual(expect.arrayContaining(['/api/photo', '/api/report']));
            expect(runtime.mount.textContent).toContain('Photo unavailable');
            expect(runtime.mount.querySelector('[aria-label="Report"] [role="status"]')).not.toBeNull();
        });
        expect(create).not.toHaveBeenCalled();
        expect(runtime.mount.querySelector('img, iframe, object, embed')).toBeNull();
    } finally {
        runtime.close();
        create.mockRestore();
    }
});

it('renders file bytes inside the View and releases them with authored effects on pagehide', async () => {
    // Observe real unmount cleanup without keeping the authored tree alive.
    const cleaned = vi.fn<(event: Event) => void>();
    window.addEventListener('authored-cleanup', cleaned);
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:inline-file');
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(noop);

    const runtime = await initializeRuntime(`export default function View() {
        useEffect(() => () => window.dispatchEvent(new Event('authored-cleanup')), []);
        return <FileViewer src="/api/report" title="Report" />;
    }`);

    const close = vi.spyOn(runtime.channel.port1, 'close');
    let request: { id: number } | undefined;
    runtime.listen((event) => {
        const command = commandSchema.parse(event.data);
        if (command.type === 'request' && command.path === '/api/report') {
            request = command;
        }
    });

    try {
        await vi.waitFor(() => expect(request).toBeDefined());
        if (!request) throw new Error('Expected a scoped file request');
        runtime.send({ id: request.id, ok: true, data: new Blob(['image'], { type: 'image/png' }) });
        await vi.waitFor(() =>
            expect(runtime.mount.querySelector('img')?.getAttribute('src')).toBe('blob:inline-file')
        );
        expect(cleaned).not.toHaveBeenCalled();
        window.dispatchEvent(new Event('pagehide'));

        // Closing the View must release displayed bytes before revoking its capabilities.
        expect(cleaned).toHaveBeenCalledOnce();
        expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:inline-file');
        expect(revoke.mock.invocationCallOrder[0]).toBeLessThan(close.mock.invocationCallOrder[0]);
    } finally {
        runtime.close();
        close.mockRestore();
        create.mockRestore();
        revoke.mockRestore();
        window.removeEventListener('authored-cleanup', cleaned);
    }
});

/** Admits real authored source and restores the sandbox-owned document after each regression. */
async function initializeRuntime(source: string, hash = '') {
    const previousSession = window.__VIEW_SESSION__;
    const previousTheme = document.documentElement.dataset.theme;
    window.__VIEW_SESSION__ = 'appearance-test-session';
    const mount = document.createElement('div');
    mount.id = 'view';
    document.body.append(mount);
    const channel = new MessageChannel();
    const runtimeUrl = pathToFileURL(path.resolve(import.meta.dirname, '../../src/views/runtime.tsx'));
    runtimeUrl.searchParams.set('fixture', String(++runtimeSequence));
    const initialize = await loadRuntime(runtimeUrl.href);
    initialize(
        {
            source,
            hash,
            session: 'appearance-test-session',
            params: {},
            navigationBaseUrl: 'https://platform.example/',
            appearance: { theme: 'light' }
        },
        channel.port1
    );

    return {
        mount,
        channel,
        listen(handler: (event: MessageEvent<unknown>) => void) {
            channel.port2.addEventListener('message', handler);
            channel.port2.start();
        },
        send(data: unknown) {
            channel.port1.dispatchEvent(new PortMessageEvent('message', { data }));
        },
        close() {
            window.dispatchEvent(new Event('pagehide'));
            channel.port1.close();
            channel.port2.close();
            mount.remove();
            window.__VIEW_SESSION__ = previousSession;

            if (previousTheme === undefined) delete document.documentElement.dataset.theme;
            else document.documentElement.dataset.theme = previousTheme;
        }
    };
}

it('ignores malformed runtime messages without consuming a pending request', async () => {
    // Arrange
    const runtime = await initializeRuntime(`export default function View() {
        const [data] = useApi('/messages');
        return <p>{data.title}</p>;
    }`);
    let id: number | undefined;
    runtime.listen((event) => {
        const command = commandSchema.parse(event.data);
        if (command.type === 'request') ({ id } = command);
    });

    try {
        await vi.waitFor(() => expect(id).toBeDefined());

        // Act
        for (const message of [
            null,
            undefined,
            'invalid',
            42,
            [],
            {},
            { type: 'appearance', appearance: null },
            { type: 'modal-layout', bounds: { x: 0, y: 0, width: -1 } },
            { id, ok: 'true', data: { title: 'Invalid reply' } },
            { id, ok: false, error: {} },
            { id, ok: true },
            { id, ok: true, data: { title: 'Invalid reply' }, type: 'unknown' }
        ]) {
            expect(() => runtime.send(message)).not.toThrow();
        }
        runtime.send({ id, ok: true, data: { title: 'Loaded after malformed messages' } });

        // Assert
        await vi.waitFor(() => expect(runtime.mount.textContent).toContain('Loaded after malformed messages'));
        expect(document.documentElement.dataset.theme).toBe('light');
        expect(runtime.mount.style.width).toBe('');
    } finally {
        runtime.close();
    }
});

it('keeps authored state and unsaved input through live appearance updates and returning to system mode', async () => {
    // A theme provider replacement must not discard View state or an uncontrolled draft.
    const runtime = await initializeRuntime(`export default function View() {
        if (typeof Fragment !== 'undefined' || typeof useContext !== 'undefined' ||
            typeof bindViewCapabilities !== 'undefined' || typeof RequestContext !== 'undefined' ||
            typeof FileRequestContext !== 'undefined' || typeof Root !== 'undefined') {
            throw new Error('Internal APIs must not be exposed to Views');
        }
        const [count, setCount] = useState(0);
        return <Stack><input aria-label="Draft" defaultValue="" />
            <button onClick={() => setCount(count + 1)}>Count {count}</button></Stack>;
    }`);

    const user = userEvent.setup();

    try {
        await vi.waitFor(() => expect(runtime.mount.querySelector('input')).not.toBeNull());
        const input = runtime.mount.querySelector('input');

        if (!input) throw new Error('Expected authored draft input');
        const button = runtime.mount.querySelector('button');

        if (!button) throw new Error('Expected authored counter button');
        await user.type(input, 'Unsaved note');
        await user.click(button);
        expect(button.textContent).toBe('Count 1');
        expect(document.documentElement.dataset.theme).toBe('light');

        for (const theme of ['dark', 'light', 'system']) {
            runtime.send({ type: 'appearance', appearance: { theme } });
            expect(document.documentElement.dataset.theme).toBe(theme === 'system' ? undefined : theme);
            expect(runtime.mount.querySelector('input')).toBe(input);
            expect(input.value).toBe('Unsaved note');
            expect(runtime.mount.querySelector('button')).toBe(button);
            expect(button.textContent).toBe('Count 1');
        }

        runtime.send({ type: 'appearance', appearance: { theme: 'invalid' } });
        expect(document.documentElement.dataset.theme).toBeUndefined();
        await user.click(button);
        expect(button.textContent).toBe('Count 2');
    } finally {
        runtime.close();
    }
});

it('bounds request failures and retries the failed query instead of leaving its cached error in place', async () => {
    // Retry must reset both the React boundary and the actual failed query.
    const runtime = await initializeRuntime(`export default function View() {
        const [data] = useApi('/api/recoverable');
        return <p>{data.message}</p>;
    }`);

    const failure = `<script>untrusted diagnostic</script>${'x'.repeat(1500)}`;
    const requests: number[] = [];

    runtime.listen((event) => {
        const command = commandSchema.parse(event.data);

        if (command.type !== 'request') return;
        requests.push(command.id);

        if (requests.length > 1) {
            runtime.send({ id: command.id, ok: true, data: { message: 'Recovered records' } });
        }
    });

    try {
        await vi.waitFor(() => expect(requests).toHaveLength(1));
        const progress = runtime.mount.querySelector('[data-slot="spinner"]');

        if (!progress) throw new Error('Expected pending View progress');
        expect(progress.getAttribute('aria-label')).toBe('Loading View');
        runtime.send({ id: requests[0], ok: false, error: failure });
        await vi.waitFor(() => expect(runtime.mount.querySelector('h2')?.textContent).toBe('View could not be loaded'));
        expect(runtime.mount.querySelector('[data-slot="spinner"]')).toBeNull();
        expect(runtime.mount.querySelector('[role="region"], section')?.getAttribute('aria-label')).toBe(
            'Solution View'
        );
        expect(runtime.mount.querySelector('[role="status"] [data-slot="empty-description"]')?.textContent).toBe(
            failure.slice(0, 1024)
        );
        expect(runtime.mount.querySelector('script')).toBeNull();
        const retry = runtime.mount.querySelector('button');

        if (!retry) throw new Error('Expected runtime Retry button');
        await userEvent.setup().click(retry);
        await vi.waitFor(() => expect(runtime.mount.textContent).toBe('Recovered records'));
        expect(requests).toHaveLength(2);
        expect(requests[1]).not.toBe(requests[0]);
    } finally {
        runtime.close();
    }
});

it('loads tab data locally without hiding the View shell and reuses it on return', async () => {
    // Arrange
    const runtime = await initializeRuntime(`function History() {
        const [data] = useApi('/api/order-history');
        return <p>{data.message}</p>;
    }
    export default function View() {
        return <>
            <h1>Order details</h1>
            <Tabs aria-label="Order" items={[
                { value: 'details', label: 'Details', content: 'Order summary' },
                { value: 'history', label: 'History', content: <History /> }
            ]} />
        </>;
    }`);
    const requests: number[] = [];
    runtime.listen((event) => {
        const command = commandSchema.parse(event.data);
        if (command.type === 'request' && command.path === '/api/order-history') requests.push(command.id);
    });

    try {
        await vi.waitFor(() => expect(runtime.mount.textContent).toContain('Order summary'));
        expect(requests).toHaveLength(0);
        const heading = runtime.mount.querySelector('h1');
        if (!heading) throw new Error('Expected order heading');
        const navigation = runtime.mount.querySelector('[role="tablist"]');
        if (!navigation) throw new Error('Expected order tab navigation');
        const tabs = runtime.mount.querySelectorAll<HTMLButtonElement>('[role="tab"]');
        if (tabs.length < 2) throw new Error('Expected order tabs');
        const user = userEvent.setup();

        // Act
        await user.click(tabs[1]);

        // Assert
        await vi.waitFor(() => expect(requests).toHaveLength(1));
        await vi.waitFor(() => {
            const progress = runtime.mount.querySelector('[role="tabpanel"] [role="status"]');
            expect(progress?.getAttribute('aria-label')).toBe('Loading tab content');
            expect(runtime.mount.querySelector('h1')).toBe(heading);
            expect(runtime.mount.querySelector('[role="tablist"]')).toBe(navigation);
            expect(heading.checkVisibility()).toBe(true);
            expect(navigation.checkVisibility()).toBe(true);
            expect(runtime.mount.querySelector('[aria-label="Loading View"]')).toBeNull();
        });
        expect(tabs[1].getAttribute('aria-selected')).toBe('true');
        runtime.send({ id: requests[0], ok: true, data: { message: 'Order created yesterday' } });
        await vi.waitFor(() =>
            expect(runtime.mount.querySelector('[role="tabpanel"]')?.textContent).toBe('Order created yesterday')
        );
        expect(runtime.mount.querySelector('[aria-label="Loading tab content"]')).toBeNull();

        await user.click(tabs[0]);
        await vi.waitFor(() => expect(runtime.mount.textContent).toContain('Order summary'));
        await user.click(tabs[1]);
        expect(runtime.mount.querySelector('[aria-label="Loading View"]')).toBeNull();
        await vi.waitFor(() =>
            expect(runtime.mount.querySelector('[role="tabpanel"]')?.textContent).toBe('Order created yesterday')
        );
        expect(requests).toHaveLength(1);
        expect(runtime.mount.querySelector('[role="status"]')).toBeNull();
        expect(heading.checkVisibility()).toBe(true);
        expect(navigation.checkVisibility()).toBe(true);
    } finally {
        runtime.close();
    }
});

it('restores independent tab groups and follows history without losing authored drafts', async () => {
    // Arrange
    const runtime = await initializeRuntime(
        `export default function View() {
        const items = [
            { value: 'overview', label: 'Overview', content: 'Overview panel' },
            { value: 'history', label: 'History', content: 'History panel' },
            { value: 'blocked', label: 'Blocked', disabled: true, content: 'Blocked panel' }
        ];
        return <><input aria-label="Draft" defaultValue="Unsaved" />
            <Tabs id="orders" defaultValue="history" items={items} />
            <Tabs id="billing" items={items} /></>;
    }`
    );
    const commands: unknown[] = [];
    runtime.listen((event) => {
        if (commandSchema.parse(event.data).type === 'url-select') commands.push(event.data);
    });

    try {
        await vi.waitFor(() => expect(runtime.mount.querySelectorAll('[role="tabpanel"]')).toHaveLength(2));
        runtime.send({ type: 'url-state', keys: ['orders', 'billing'], search: 'orders=overview&billing=history' });
        await vi.waitFor(() =>
            expect(runtime.mount.querySelector('[role="tabpanel"]')?.textContent).toBe('Overview panel')
        );
        const groups = runtime.mount.querySelectorAll('[data-slot="tabs"]');
        const input = runtime.mount.querySelector('input');
        const history = [...groups[0].querySelectorAll<HTMLButtonElement>('[role="tab"]')].at(1);
        if (!input || !history) throw new Error('Expected authored tabs and draft');
        expect(groups[0]?.textContent).toContain('Overview panel');
        expect(groups[1]?.textContent).toContain('History panel');
        const user = userEvent.setup();
        await user.type(input, ' draft');

        // Act
        await user.click(history);

        // Assert
        await vi.waitFor(() => expect(commands).toEqual([{ type: 'url-select', key: 'orders', value: null }]));
        expect(history.getAttribute('aria-selected')).toBe('true');
        runtime.send({ type: 'url-state', keys: ['orders', 'billing'], search: 'orders=overview&billing=history' });
        await vi.waitFor(() => expect(groups[0]?.textContent).toContain('Overview panel'));
        expect(groups[1]?.textContent).toContain('History panel');
        runtime.send({ type: 'url-state', keys: ['orders', 'billing'], search: 'orders=blocked&billing=unknown' });
        await vi.waitFor(() => {
            expect(groups[0]?.textContent).toContain('History panel');
            expect(groups[1]?.textContent).toContain('Overview panel');
        });
        runtime.send({ type: 'url-state', keys: ['orders', 'billing'], search: '' });
        await vi.waitFor(() => expect(groups[0]?.textContent).toContain('History panel'));
        expect(runtime.mount.querySelector('input')).toBe(input);
        expect(input.value).toBe('Unsaved draft');
        expect(commands).toHaveLength(1);
    } finally {
        runtime.close();
    }
});

it('restores host menu fragments and selects optimistically without navigating the sandbox', async () => {
    // Arrange
    const sandboxUrl = window.location.href;
    const runtime = await initializeRuntime(
        `export default function View() {
            return <><input aria-label="Draft" defaultValue="Keep this" />
                <Menu items={[{ type: 'group', label: 'Settings', items: [
                    { value: 'general', label: 'General', content: <p>General settings</p> },
                    { value: 'approvals', label: 'Approvals', content: <p>Approval settings</p> }
                ]}]} /></>;
        }`,
        '#approvals'
    );
    const commands: unknown[] = [];
    runtime.listen((event) => {
        const command = commandSchema.parse(event.data);
        if (command.type === 'menu') commands.push(command);
    });

    try {
        await vi.waitFor(() => expect(runtime.mount.textContent).toContain('Approval settings'));
        const draft = runtime.mount.querySelector('input');
        const general = runtime.mount.querySelector('a[href="#general"]');
        if (!draft || !general) throw new Error('Expected settings menu and draft');
        draft.value = 'Unsaved draft';

        // Act
        await userEvent.setup().click(general);

        // Assert
        expect(runtime.mount.textContent).toContain('General settings');
        await vi.waitFor(() => expect(commands).toEqual([{ type: 'menu', slug: 'general' }]));
        await userEvent.setup().click(general);
        await timers.setImmediate();
        expect(commands).toEqual([{ type: 'menu', slug: 'general' }]);
        expect(window.location.href).toBe(sandboxUrl);
        runtime.send({ type: 'menu', hash: '#approvals' });
        await vi.waitFor(() => expect(runtime.mount.textContent).toContain('Approval settings'));
        runtime.send({ type: 'menu', hash: '#unknown' });
        await vi.waitFor(() => expect(runtime.mount.textContent).toContain('General settings'));
        runtime.send({ type: 'menu', hash: '' });
        await vi.waitFor(() => expect(runtime.mount.textContent).toContain('General settings'));
        expect(runtime.mount.querySelector('input')).toBe(draft);
        expect(draft.value).toBe('Unsaved draft');
        expect(commands).toHaveLength(1);
        expect(window.location.href).toBe(sandboxUrl);
    } finally {
        runtime.close();
    }
});

it('restores ID-keyed filters and tabs without losing drafts or controlled ownership', async () => {
    // Arrange
    const runtime = await initializeRuntime(`export default function View() {
        const [query, setQuery] = useState(createFilterQuery());
        const [reason, setReason] = useState('');
        return <><input aria-label="Draft" defaultValue="Unsaved" />
            <Tabs id="section" items={[
                { value: 'overview', label: 'Overview', content: 'Overview panel' },
                { value: 'activity', label: 'Activity', content: 'Activity panel' }
            ]} />
            <Filters id="inventory" fields={[{ id: 'city', label: 'City' }]}
                query={query} onQueryChange={(next, details) => { setQuery(next); setReason(details.reason); }} />
            <output>{JSON.stringify({ query, reason })}</output></>;
    }`);
    const commands: ReturnType<typeof commandSchema.parse>[] = [];
    runtime.listen((event) => {
        commands.push(commandSchema.parse(event.data));
    });
    const nested = {
        id: 'root',
        type: 'group',
        combinator: 'or',
        rules: [
            { id: 'a', type: 'rule', path: ['city'], operator: 'contains', value: 'Rome', negated: true },
            {
                id: 'nested',
                type: 'group',
                combinator: 'and',
                rules: [{ id: 'b', type: 'rule', path: ['city'], operator: '', value: ['Paris', 'Berlin'] }]
            }
        ]
    };
    const restoredSearch = new URLSearchParams({ section: 'activity', inventory: JSON.stringify(nested) }).toString();

    try {
        await vi.waitFor(() =>
            expect(commands).toContainEqual({ type: 'url-subscribe', keys: ['section', 'inventory'] })
        );
        const draft = runtime.mount.querySelector('input');
        if (!draft) throw new Error('Expected draft');
        draft.value = 'Keep this';

        // Act
        runtime.send({ type: 'url-state', keys: ['section', 'inventory'], search: restoredSearch });

        // Assert
        await vi.waitFor(() => {
            expect(runtime.mount.querySelector('[role="tabpanel"]')?.textContent).toBe('Activity panel');
            expect(JSON.parse(runtime.mount.querySelector('output')?.textContent ?? '{}')).toEqual({
                query: nested,
                reason: 'restore'
            });
        });
        const overview = runtime.mount.querySelector<HTMLButtonElement>('[role="tab"]');
        if (!overview) throw new Error('Expected overview');
        await userEvent.setup().click(overview);
        await vi.waitFor(() => expect(commands).toContainEqual({ type: 'url-select', key: 'section', value: null }));
        runtime.send({ type: 'url-state', keys: ['section', 'inventory'], search: '' });
        await vi.waitFor(() => {
            const state: unknown = JSON.parse(runtime.mount.querySelector('output')?.textContent ?? '{}');
            expect(state).toHaveProperty('query.rules', []);
        });
        runtime.send({ type: 'url-state', keys: ['section', 'inventory'], search: restoredSearch });
        await vi.waitFor(() => expect(runtime.mount.querySelector('output')?.textContent).toContain('Rome'));
        runtime.send({ type: 'url-state', keys: ['section', 'inventory'], search: 'inventory=%7Binvalid' });
        await vi.waitFor(() => {
            const state: unknown = JSON.parse(runtime.mount.querySelector('output')?.textContent ?? '{}');
            expect(state).toHaveProperty('query.rules', []);
        });
        expect(runtime.mount.querySelector('input')).toBe(draft);
        expect(draft.value).toBe('Keep this');
        expect(commands.filter((command) => command.type === 'url-select')).toHaveLength(1);
    } finally {
        runtime.close();
    }
});

it.each(['', 'section=history'])(
    'keeps controlled tab ownership and reports restored selections once for %s',
    async (search) => {
        // Arrange
        const runtime = await initializeRuntime(
            `export default function View() {
        const [value, setValue] = useState('${search ? 'overview' : 'history'}');
        const [changes, setChanges] = useState(0);
        return <><output>{changes}</output><Tabs id="section" value={value} onValueChange={next => {
            setChanges(count => count + 1);
            setValue(next);
        }} items={[
            { value: 'overview', label: 'Overview', content: 'Overview panel' },
            { value: 'history', label: 'History', content: 'History panel' }
        ]} /></>;
    }`
        );

        try {
            await vi.waitFor(() => expect(runtime.mount.querySelector('[role="tab"]')).not.toBeNull());
            runtime.send({ type: 'url-state', keys: ['section'], search });
            await vi.waitFor(() =>
                expect(runtime.mount.querySelector('[role="tabpanel"]')?.textContent).toBe('History panel')
            );
            await vi.waitFor(() => expect(runtime.mount.querySelector('output')?.textContent).toBe(search ? '1' : '0'));
            const overview = runtime.mount.querySelector<HTMLButtonElement>('[role="tab"]');
            if (!overview) throw new Error('Expected overview tab');

            // Act
            await userEvent.setup().click(overview);
            runtime.send({ type: 'url-state', keys: ['section'], search: '' });

            // Assert
            await vi.waitFor(() =>
                expect(runtime.mount.querySelector('[role="tabpanel"]')?.textContent).toBe('Overview panel')
            );
            expect(runtime.mount.querySelector('output')?.textContent).toBe(search ? '2' : '1');
            runtime.send({ type: 'url-state', keys: ['section'], search: 'section=history' });
            await vi.waitFor(() =>
                expect(runtime.mount.querySelector('[role="tabpanel"]')?.textContent).toBe('History panel')
            );
            expect(runtime.mount.querySelector('output')?.textContent).toBe(search ? '3' : '2');
        } finally {
            runtime.close();
        }
    }
);

it('updates host subscriptions only when the first or last control for a URL key changes', async () => {
    // Arrange
    const runtime = await initializeRuntime(`export default function View() {
        const [first, setFirst] = useState(true);
        const [second, setSecond] = useState(true);
        const items = [
            { value: 'overview', label: 'Overview', content: 'Overview panel' },
            { value: 'history', label: 'History', content: 'History panel' }
        ];
        return <>
            <button onClick={() => setFirst(false)}>Remove first</button>
            <button onClick={() => setSecond(false)}>Remove second</button>
            {first && <Tabs id="section" items={items} />}
            {second && <Tabs id="section" items={items} />}
        </>;
    }`);
    const send = vi.spyOn(runtime.channel.port1, 'postMessage');
    const subscriptions = () =>
        send.mock.calls
            .map(([message]) => commandSchema.parse(message))
            .filter((message) => message.type === 'url-subscribe');

    try {
        await vi.waitFor(() => expect(runtime.mount.querySelectorAll('[role="tablist"]')).toHaveLength(2));
        expect(subscriptions()).toEqual([{ type: 'url-subscribe', keys: ['section'] }]);
        const buttons = runtime.mount.querySelectorAll('button');

        // Act
        await userEvent.setup().click(buttons[0]);

        // Assert
        expect(runtime.mount.querySelectorAll('[role="tablist"]')).toHaveLength(1);
        expect(subscriptions()).toEqual([{ type: 'url-subscribe', keys: ['section'] }]);

        // Act
        await userEvent.setup().click(buttons[1]);

        // Assert
        expect(runtime.mount.querySelectorAll('[role="tablist"]')).toHaveLength(0);
        expect(subscriptions()).toEqual([
            { type: 'url-subscribe', keys: ['section'] },
            { type: 'url-subscribe', keys: [] }
        ]);
    } finally {
        runtime.close();
        send.mockRestore();
    }
});

it('restores controlled tabs only when their ready URL key changes, including ID changes and removal', async () => {
    // Arrange
    const runtime = await initializeRuntime(`export default function View() {
        const [id, setId] = useState('section');
        const [changes, setChanges] = useState([]);
        return <><output>{JSON.stringify(changes)}</output>
            <button onClick={() => setId('billing')}>Switch group</button>
            <Tabs id={id} value="history" onValueChange={next => setChanges(values => [...values, next])}
                items={[
                    { value: 'overview', label: 'Overview', content: 'Overview panel' },
                    { value: 'history', label: 'History', content: 'History panel' }
                ]} /></>;
    }`);
    const commands: unknown[] = [];
    runtime.listen((event) => {
        commands.push(commandSchema.parse(event.data));
    });
    const send = vi.spyOn(runtime.channel.port1, 'postMessage');
    const changes = (): unknown => JSON.parse(runtime.mount.querySelector('output')?.textContent ?? '[]');

    try {
        await vi.waitFor(() => expect(commands).toContainEqual({ type: 'url-subscribe', keys: ['section'] }));

        // Act
        await act(async () => {
            runtime.send({ type: 'url-state', keys: ['inventory'], search: 'section=overview' });
        });
        expect(changes()).toEqual([]);
        await act(async () => {
            runtime.send({ type: 'url-state', keys: ['section', 'inventory'], search: '' });
        });
        expect(changes()).toEqual([]);
        const overview = runtime.mount.querySelector<HTMLButtonElement>('[role="tab"]');
        if (!overview) throw new Error('Expected overview tab');
        await userEvent.setup().click(overview);
        await act(async () => {
            runtime.send({ type: 'url-state', keys: ['section', 'inventory'], search: '' });
        });

        // Assert
        await vi.waitFor(() => expect(changes()).toEqual(['overview']));
        expect(runtime.mount.querySelector('[role="tabpanel"]')?.textContent).toBe('History panel');
        await act(async () => {
            runtime.send({ type: 'url-state', keys: ['section', 'inventory'], search: 'inventory=changed' });
        });
        expect(send.mock.calls.some(([message]) => commandSchema.parse(message).type === 'url-select')).toBe(false);
        expect(changes()).toEqual(['overview']);

        // Act
        runtime.send({ type: 'url-state', keys: ['section', 'inventory'], search: 'section=overview' });
        await vi.waitFor(() => expect(changes()).toEqual(['overview', 'overview']));
        await act(async () => {
            runtime.send({
                type: 'url-state',
                keys: ['section', 'inventory'],
                search: 'section=overview&inventory=changed'
            });
        });
        const switchGroup = runtime.mount.querySelector('button');
        if (!switchGroup) throw new Error('Expected group switch');
        await userEvent.setup().click(switchGroup);
        await vi.waitFor(() => expect(commands).toContainEqual({ type: 'url-subscribe', keys: ['billing'] }));
        runtime.send({ type: 'url-state', keys: ['billing'], search: '' });

        // Assert
        await vi.waitFor(() => expect(runtime.mount.querySelector('[data-slot="tabs"]')?.id).toBe('billing'));
        expect(changes()).toEqual(['overview', 'overview']);
        await act(async () => {
            runtime.send({ type: 'url-state', keys: ['billing'], search: 'billing=history' });
        });
        runtime.send({ type: 'url-state', keys: ['billing'], search: '' });
        await vi.waitFor(() => expect(changes()).toEqual(['overview', 'overview', 'overview']));
        expect(runtime.mount.querySelector('[role="tabpanel"]')?.textContent).toBe('History panel');
    } finally {
        runtime.close();
        send.mockRestore();
    }
});

it('keeps a draft in a retained authored tab while selecting another panel', async () => {
    const runtime = await initializeRuntime(`export default function View() {
        return <Tabs aria-label="Order" items={[
            {
                value: 'details', label: 'Details', keepMounted: true,
                content: <input aria-label="Order draft" defaultValue="Draft" />
            },
            { value: 'history', label: 'History', content: 'Order history' }
        ]} />;
    }`);

    try {
        await vi.waitFor(() => expect(runtime.mount.querySelector('input')).not.toBeNull());
        const input = runtime.mount.querySelector<HTMLInputElement>('input');
        const tabs = runtime.mount.querySelectorAll<HTMLButtonElement>('[role="tab"]');
        const user = userEvent.setup();

        if (!input || tabs.length < 2) throw new Error('Expected order tabs');
        await user.type(input, ' order');

        await user.click(tabs[1]);
        await vi.waitFor(() => expect(tabs[1].getAttribute('aria-selected')).toBe('true'));
        await user.click(tabs[0]);
        await vi.waitFor(() => expect(tabs[0].getAttribute('aria-selected')).toBe('true'));
        expect(runtime.mount.querySelector('input')).toBe(input);
        expect(input.value).toBe('Draft order');
    } finally {
        runtime.close();
    }
});

it('sorts authored grid results and reports row actions', async () => {
    const runtime = await initializeRuntime(`export default function View() {
        const [selected, setSelected] = useState('');
        const columns = useMemo(() => [{
            header: 'Orders',
            columns: [{
                accessorKey: 'name',
                header: ({ column }) => <DataGridColumnHeader column={column} title="Order" />
            }]
        }], []);
        const table = useTable({
            features: dataGridFeatures,
            data: [{ name: 'Zebra' }, { name: 'Alpha' }],
            columns
        });
        return <>
            <DataGrid table={table}
                onRowClick={(row) => setSelected(row.name)}>
                <DataGridContainer>
                    <DataGridTable />
                </DataGridContainer>
            </DataGrid>
            <output>{selected}</output>
        </>;
    }`);

    try {
        await vi.waitFor(() => expect(runtime.mount.querySelector('tbody tr')?.textContent).toBe('Zebra'));
        const sort = runtime.mount.querySelector<HTMLButtonElement>('thead button');

        if (!sort) throw new Error('Expected order sorting control');
        const user = userEvent.setup();
        await user.click(sort);
        await vi.waitFor(() => expect(runtime.mount.querySelector('tbody tr')?.textContent).toBe('Alpha'));
        const first = runtime.mount.querySelector<HTMLElement>('tbody tr');

        if (!first) throw new Error('Expected sorted order');
        await user.click(first);
        await vi.waitFor(() => expect(runtime.mount.querySelector('output')?.textContent).toBe('Alpha'));
    } finally {
        runtime.close();
    }
});

it('submits options-based Select and Combobox controls exported to authored JSX as selected form values', async () => {
    // Missing public exports or accidental adapter semantics must not break authored native form controls.
    const runtime = await initializeRuntime(`export default function View() {
        return <form>
            <Field name="status"><Select aria-label="Status" defaultValue="open" options={[{ value: 'open', label: 'Open' }, { value: 'closed', label: 'Closed' }]} /></Field>
            <Field name="assignee"><Combobox aria-label="Assignee" defaultValue="Ada" options={[{ value: 'Ada', label: 'Ada' }, { value: 'Grace', label: 'Grace' }]} /></Field>
        </form>;
    }`);

    try {
        await vi.waitFor(() => expect(runtime.mount.querySelector('form')).not.toBeNull());
        const form = runtime.mount.querySelector('form');

        if (!form) throw new Error('Expected authored native form');
        const user = userEvent.setup();
        const select = form.querySelector('[aria-label="Status"]');

        if (!select) throw new Error('Expected exported Select trigger');
        await user.click(select);
        await vi.waitFor(() =>
            expect(document.querySelector('[role="option"][data-slot="select-item"]')).not.toBeNull()
        );

        const closed = [...document.querySelectorAll('[role="option"]')].find((item) => item.textContent === 'Closed');

        if (!closed) throw new Error('Expected composed Select option');
        await user.click(closed);
        const input = form.querySelector<HTMLInputElement>('input[aria-label="Assignee"]');

        if (!input) throw new Error('Expected exported Combobox input');
        await user.clear(input);
        await user.type(input, 'Gra');
        await vi.waitFor(() =>
            expect(document.querySelector('[data-slot="combobox-item"]')?.textContent).toBe('Grace')
        );
        const grace = document.querySelector('[data-slot="combobox-item"]');

        if (!grace) throw new Error('Expected filtered Combobox option');
        await user.click(grace);
        await vi.waitFor(() => {
            const data = new FormData(form);
            expect(data.get('status')).toBe('closed');
            expect(data.get('assignee')).toBe('Grace');
        });
    } finally {
        runtime.close();
    }
});

it('edits and resets native form fields through the authored View boundary', async () => {
    const runtime = await initializeRuntime(`export default function View() {
        const [draft, setDraft] = useState('Initial');
        const [checked, setChecked] = useState(true);
        return <Box width={draft === 'Initial' ? 320 : 480} background="outline" onResetCapture={() => { setDraft('Initial'); setChecked(true); }}>
        <form>
            <Field id="draft" name="draft" label="Draft"><Input value={draft} onChange={setDraft} /></Field>
            <Field name="notes"><Textarea aria-label="Notes" defaultValue="Original notes" /></Field>
            <Field name="approved" label="Approved"><Checkbox value={checked} onChange={setChecked} /></Field>
            <output>{draft}</output>
            <button type="reset">Reset</button>
        </form>
        </Box>;
    }`);

    try {
        await vi.waitFor(() => expect(runtime.mount.querySelector('form')).not.toBeNull());
        const form = runtime.mount.querySelector('form');
        const input = runtime.mount.querySelector<HTMLInputElement>('#draft');
        const notes = runtime.mount.querySelector('textarea');
        const approval = [...runtime.mount.querySelectorAll('label')].find((label) => label.textContent === 'Approved');
        const reset = runtime.mount.querySelector('button[type="reset"]');

        if (!form || !input || !notes || !approval || !reset) throw new Error('Expected the authored form controls');
        const user = userEvent.setup();
        await user.clear(input);
        await user.type(input, 'Edited');
        await user.clear(notes);
        await user.type(notes, 'New notes');
        expect(runtime.mount.querySelector('output')?.textContent).toBe('Edited');
        expect(runtime.mount.querySelector<HTMLElement>('[data-slot="box"]')?.style.width).toBe('480px');
        expect(runtime.mount.querySelector('#draft')).toBe(input);
        expect(new FormData(form).get('draft')).toBe('Edited');
        expect(new FormData(form).get('notes')).toBe('New notes');
        expect(new FormData(form).getAll('approved')).toEqual(['on']);
        await user.click(approval);
        expect(new FormData(form).has('approved')).toBe(false);
        await user.click(reset);
        await vi.waitFor(() => expect(input.value).toBe('Initial'));
        expect(notes.value).toBe('Original notes');
        await vi.waitFor(() => expect(new FormData(form).getAll('approved')).toEqual(['on']));
        expect(runtime.mount.querySelector('output')?.textContent).toBe('Initial');
        expect(runtime.mount.querySelector<HTMLElement>('[data-slot="box"]')?.style.width).toBe('320px');
    } finally {
        runtime.close();
    }
});

it('keeps navigation and attachment downloads on distinct scoped capabilities in authored Views', async () => {
    const runtime = await initializeRuntime(`export default function View() {
        return <>
            <p role="status">{[typeof request, typeof download, typeof navigate].join(',')}</p>
            <Link href="/orders" aria-label="Orders"><span>Orders</span></Link>
            <Link href="/items">Items</Link>
            <Link href="/api/report" download="reports/report.pdf">Download report</Link>
        </>;
    }`);

    const navigation = vi.fn();
    const downloads = vi.fn();

    runtime.listen((event) => {
        const command = commandSchema.parse(event.data);

        if (command.type === 'navigate') navigation(command.path);

        if (command.type === 'download') {
            downloads(command.path, command.filename);
            runtime.send({ id: command.id, ok: true, data: null });
        }
    });

    try {
        await vi.waitFor(() =>
            expect(runtime.mount.querySelector('[role="status"]')?.textContent).toBe('undefined,undefined,undefined')
        );
        const orders = runtime.mount.querySelector<HTMLAnchorElement>('a[aria-label="Orders"]');

        const report = [...runtime.mount.querySelectorAll('a')].find(
            (anchor) => anchor.textContent === 'Download report'
        );

        if (!orders || !report) throw new Error('Expected the authored navigation and attachment links');

        const user = userEvent.setup();

        await user.click(orders);
        await vi.waitFor(() => expect(navigation).toHaveBeenCalledExactlyOnceWith('/orders'));
        expect(downloads).not.toHaveBeenCalled();
        expect(report.getAttribute('download')).toBe('reports/report.pdf');
        await user.click(report);
        await vi.waitFor(() => expect(downloads).toHaveBeenCalledExactlyOnceWith('/api/report', 'reports_report.pdf'));
        expect(navigation).toHaveBeenCalledTimes(1);
        const items = [...runtime.mount.querySelectorAll('a')].find((anchor) => anchor.textContent === 'Items');
        if (!items) throw new Error('Expected the authored navigation link');
        await user.click(items);
        await vi.waitFor(() => expect(navigation).toHaveBeenLastCalledWith('/items'));
    } finally {
        runtime.close();
    }
});

it('provides authored confirmations without an element or wrapper and balances host modal activity', async () => {
    // Arrange
    const runtime = await initializeRuntime(`export default function View() {
        const confirm = useConfirm();
        const [deleted, setDeleted] = useState(false);
        const form = useForm('/api/item', { method: 'DELETE', onSuccess: () => setDeleted(true) });
        return <>
            <Button onClick={() => confirm({ title: 'Delete item?', actionLabel: 'Delete', onAction: () => form.submit() })}>Open</Button>
            <Text>{deleted ? 'Deleted' : 'Ready'}</Text>
        </>;
    }`);
    const modal = vi.fn();
    const request = vi.fn();
    runtime.listen((event) => {
        const command = commandSchema.parse(event.data);
        if (command.type === 'modal') modal(command.open);
        if (command.type === 'request') {
            request(command.path, command.method);
            runtime.send({ id: command.id, ok: true, data: null });
        }
    });

    try {
        const user = userEvent.setup();
        await vi.waitFor(() => expect(runtime.mount.querySelector('button')).not.toBeNull());
        const opener = runtime.mount.querySelector('button');
        if (!opener) throw new Error('Missing confirmation opener');

        // Act
        await user.click(opener);
        await vi.waitFor(() => expect(modal.mock.calls).toEqual([[true]]));
        const submit = [...document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')].at(1);
        if (!submit) throw new Error('Missing confirmation action');
        await user.click(submit);

        // Assert
        await vi.waitFor(() => expect(runtime.mount.textContent).toContain('Deleted'));
        expect(request).toHaveBeenCalledExactlyOnceWith('/api/item', 'DELETE');
        await vi.waitFor(() => expect(document.querySelector('[role="alertdialog"]')).toBeNull());
        await vi.waitFor(() => expect(modal.mock.calls).toEqual([[true], [false]]));
    } finally {
        runtime.close();
    }
});

it('keeps the host modal active until the last nested dialog closes', async () => {
    // Arrange
    const runtime = await initializeRuntime(`export default function View() {
        return <div style={{height: 6000}}>
            <Dialog title="Order details" defaultOpen>
                <Dialog title="Attachment" size="full" trigger={<Button>Preview</Button>} />
            </Dialog>
        </div>;
    }`);

    const modal = vi.fn();
    runtime.listen((event) => {
        const command = commandSchema.parse(event.data);

        if (command.type === 'modal') modal(command.open);
    });

    try {
        // Act
        await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).not.toBeNull());
        const dialog = document.querySelector<HTMLElement>('[role="dialog"]');

        if (!dialog) throw new Error('Missing standard dialog');
        await vi.waitFor(() => expect(modal).toHaveBeenCalledExactlyOnceWith(true));
        const trigger = dialog.querySelector<HTMLButtonElement>('[data-slot="dialog-trigger"]');

        if (!trigger) throw new Error('Missing fullscreen trigger');
        const user = userEvent.setup();
        await user.click(trigger);
        await vi.waitFor(() => expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(2));
        await user.keyboard('{Escape}');
        await vi.waitFor(() => expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1));

        // Assert
        expect(document.activeElement).toBe(trigger);
        expect(modal.mock.calls).toEqual([[true]]);
        await user.keyboard('{Escape}');
        await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull());
        await vi.waitFor(() => expect(modal.mock.calls).toEqual([[true], [false]]));
    } finally {
        runtime.close();
    }
});

it('preserves background geometry during fullscreen promotion and restores normal layout on close', async () => {
    // Arrange
    const runtime = await initializeRuntime(`export default function View() {
        return <><Text>Tenancies</Text><Dialog title="New tenancy" defaultOpen /></>;
    }`);

    try {
        await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).not.toBeNull());
        const view = runtime.mount.firstElementChild;
        const dialog = document.querySelector('[role="dialog"]');

        // Act
        await act(async () =>
            runtime.channel.port2.postMessage({ type: 'modal-layout', bounds: { x: 280, y: -160, width: 1040 } })
        );

        // Assert
        await vi.waitFor(() => expect(runtime.mount.style.width).toBe('1040px'));
        expect(runtime.mount.style.left).toBe('280px');
        expect(runtime.mount.style.top).toBe('-160px');
        expect(runtime.mount.style.transform).toBe('');
        expect(runtime.mount.contains(dialog)).toBe(false);
        expect(runtime.mount.firstElementChild).toBe(view);

        await act(async () => runtime.channel.port2.postMessage({ type: 'modal-layout', bounds: null }));
        await vi.waitFor(() => expect(runtime.mount.style.width).toBe(''));
        expect(runtime.mount.style.left).toBe('');
        expect(runtime.mount.style.top).toBe('');
        expect(runtime.mount.style.position).toBe('');
        expect(runtime.mount.firstElementChild).toBe(view);
    } finally {
        runtime.close();
    }
});

it('keeps evaluation diagnostics bounded and inert in the same Solution View region', async () => {
    const failure = `<img src=x onerror=alert(1)>${'y'.repeat(1500)}`;
    const runtime = await initializeRuntime(`throw new Error(${JSON.stringify(failure)});`);

    try {
        await vi.waitFor(() => expect(runtime.mount.querySelector('h2')?.textContent).toBe('View compilation failed'));
        expect(runtime.mount.querySelector('section')?.getAttribute('aria-label')).toBe('Solution View');
        expect(runtime.mount.querySelector('[role="status"] [data-slot="empty-description"]')?.textContent).toBe(
            failure.slice(0, 1024)
        );
        expect(runtime.mount.querySelector('img')).toBeNull();
        expect(runtime.mount.querySelector('button')).toBeNull();
    } finally {
        runtime.close();
    }
});
