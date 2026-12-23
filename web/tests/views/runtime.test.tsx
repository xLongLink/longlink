// @vitest-environment happy-dom
import { pick } from 'es-toolkit/compat';
import { act } from 'react';
import { beforeAll, expect, it, vi } from 'vitest';

import { commandSchema } from '@/views/protocol';

import { actEnvironment } from '../act';
import { initializeRuntime } from './runtime-fixture';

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

type Runtime = Awaited<ReturnType<typeof initializeRuntime>>;

function observedPort() {
    const channel = new MessageChannel();
    const close = vi.spyOn(channel.port1, 'close');
    return {
        port: channel.port1,
        close,
        [Symbol.dispose]() {
            channel.port1.close();
            channel.port2.close();
            close.mockRestore();
        }
    };
}

it('ignores a mismatched session and releases an admitted port when its mount is absent', async () => {
    // Arrange
    using observed = observedPort();
    const { initialize } = await import('@/views/runtime');
    const proof = {
        source: 'export default function View() { return null; }',
        params: {},
        navigationBaseUrl: 'https://platform.example/',
        appearance: { theme: 'system' }
    };

    // Act
    await initialize({ ...proof, session: 'wrong-session' }, observed.port);
    await initialize({ ...proof, session: 'runtime-test-session', params: { id: 42 } }, observed.port);

    // Assert
    expect(observed.close).not.toHaveBeenCalled();
    await initialize({ ...proof, session: 'runtime-test-session' }, observed.port);
    expect(observed.close).toHaveBeenCalledOnce();
    await initialize({ ...proof, session: 'runtime-test-session' }, observed.port);
    expect(observed.close).toHaveBeenCalledOnce();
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
    using runtime = await initializeRuntime(source);

    // Assert
    await vi.waitFor(() => expect(runtime.mount.textContent).toBe('Native constructors: 24 × 12'));
});

it('loads gallery images concurrently with Solution-owned icons', async () => {
    // Arrange
    using runtime = await initializeRuntime(
        'export default function View() { return <><Icon icon="search" size="sm" />{Array.from({ length: 12 }, (_, index) => <Image key={index} src={\'/api/photos/\' + index} alt={\'Photo \' + index} />)}</>; }'
    );

    const requests: { id: number; path: string }[] = [];

    // Hold image responses until every request is in flight.
    runtime.listen((event) => {
        const command = commandSchema.parse(event.data);

        if (command.type !== 'request') return;
        requests.push(command);
    });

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
}, 30_000);

function observeSubmission(runtime: Runtime) {
    const close = vi.spyOn(runtime.channel.port1, 'close');
    const received = vi.fn();
    const settled = vi.fn<(event: Event) => void>();
    window.addEventListener('pending-request-settled', settled);
    runtime.listen((event) => {
        const command = commandSchema.parse(event.data);

        if (command.type === 'request') received(command);
    });
    return {
        close,
        received,
        settled,
        [Symbol.dispose]() {
            close.mockRestore();
            window.removeEventListener('pending-request-settled', settled);
        }
    };
}

it('rejects an unfinished authored submission with View closed on pagehide before its deadline', async () => {
    // Arrange
    using runtime = await initializeRuntime(`export default function View() {
        const form = useForm('/api/pending');
        useEffect(() => {
            form.submit().then(
                () => window.dispatchEvent(new CustomEvent('pending-request-settled', { detail: 'Request completed' })),
                error => window.dispatchEvent(new CustomEvent('pending-request-settled', { detail: error.message }))
            );
        }, []);
        return <p role="status">Request pending</p>;
    }`);
    using submission = observeSubmission(runtime);
    // Act
    await vi.waitFor(() =>
        expect(submission.received).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ type: 'request', path: '/api/pending', method: 'POST' })
        )
    );
    expect(runtime.mount.querySelector('[role="status"]')?.textContent).toBe('Request pending');
    expect(submission.settled).not.toHaveBeenCalled();
    expect(submission.close).not.toHaveBeenCalled();
    window.dispatchEvent(new Event('pagehide'));

    // Assert
    expect(submission.close).toHaveBeenCalled();
    await vi.waitFor(
        () =>
            expect(submission.settled).toHaveBeenCalledExactlyOnceWith(
                expect.objectContaining({ detail: 'View closed' })
            ),
        { timeout: 2000 }
    );
}, 10_000);

function pendingUpload() {
    const { promise: bytes, resolve: finishRead } = Promise.withResolvers<ArrayBuffer>();
    const read = vi.spyOn(File.prototype, 'arrayBuffer').mockReturnValue(bytes);
    const settled = vi.fn<(event: Event) => void>();
    window.addEventListener('upload-settled', settled);
    return {
        read,
        finishRead,
        settled,
        [Symbol.dispose]() {
            read.mockRestore();
            window.removeEventListener('upload-settled', settled);
        }
    };
}

it('rejects an upload that finishes reading after pagehide without sending it to the host', async () => {
    // Arrange
    using upload = pendingUpload();
    using runtime = await initializeRuntime(`export default function View() {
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

    await vi.waitFor(() => expect(upload.read).toHaveBeenCalled());

    // Act
    using environment = actEnvironment();
    await act(async () => {
        window.dispatchEvent(new Event('pagehide'));
        upload.finishRead(new ArrayBuffer(8));
    });

    // Assert
    await vi.waitFor(() =>
        expect(upload.settled).toHaveBeenCalledWith(expect.objectContaining({ detail: 'View closed' }))
    );
    expect(commands).toEqual([]);
});

it('ignores malformed runtime messages without consuming a pending request', async () => {
    // Arrange
    using runtime = await initializeRuntime(`export default function View() {
        const [data] = useApi('/messages');
        return <p>{data.title}</p>;
    }`);
    let id: number | null = null;
    runtime.listen((event) => {
        const command = commandSchema.parse(event.data);
        if (command.type === 'request') ({ id } = command);
    });

    await vi.waitFor(() => expect(id).not.toBeNull());

    // Act
    for (const message of [
        null,
        undefined,
        'invalid',
        42,
        [],
        {},
        { type: 'appearance', appearance: null },
        { type: 'modal-layout', bounds: pick(new DOMRect(0, 0, -1), ['x', 'y', 'width']) },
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
});

async function promote(runtime: Runtime) {
    await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).not.toBeNull());
    const view = runtime.mount.firstElementChild;
    const dialog = document.querySelector('[role="dialog"]');

    // Act
    await act(async () =>
        runtime.channel.port2.postMessage({
            type: 'modal-layout',
            bounds: pick(new DOMRect(280, -160, 1040), ['x', 'y', 'width'])
        })
    );

    // Assert
    await vi.waitFor(() => expect(runtime.mount.style.width).toBe('1040px'));
    expect(runtime.mount.style.left).toBe('280px');
    expect(runtime.mount.style.top).toBe('-160px');
    expect(runtime.mount.style.transform).toBe('');
    expect(runtime.mount.contains(dialog)).toBe(false);
    return view;
}

it('preserves background geometry during fullscreen promotion and restores normal layout on close', async () => {
    // Arrange
    using runtime = await initializeRuntime(`export default function View() {
        return <><Text>Tenancies</Text><Dialog title="New tenancy" defaultOpen /></>;
    }`);

    const view = await promote(runtime);
    expect(runtime.mount.firstElementChild).toBe(view);
    await act(async () => runtime.channel.port2.postMessage({ type: 'modal-layout', bounds: null }));
    await vi.waitFor(() => expect(runtime.mount.style.width).toBe(''));
    expect(runtime.mount.style.left).toBe('');
    expect(runtime.mount.style.top).toBe('');
    expect(runtime.mount.style.position).toBe('');
    expect(runtime.mount.firstElementChild).toBe(view);
});
