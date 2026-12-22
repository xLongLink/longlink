// @vitest-environment happy-dom
import userEvent from '@testing-library/user-event';
import { noop } from 'es-toolkit';
import { expect, it, vi } from 'vitest';

import { commandSchema } from '@/views/protocol';

import { initializeRuntime } from './runtime-fixture';

type Runtime = Awaited<ReturnType<typeof initializeRuntime>>;

function photoUrls() {
    const urls: string[] = [];
    const create = vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
        const url = `blob:photo-${urls.length + 1}`;
        urls.push(url);
        return url;
    });
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(noop);
    return {
        urls,
        revoke,
        [Symbol.dispose]() {
            create.mockRestore();
            revoke.mockRestore();
        }
    };
}

function servePhotos(runtime: Runtime) {
    let version = 1;
    const counts = { writes: 0, images: 0, reads: 0 };
    function write(id: number) {
        counts.writes += 1;
        if (counts.writes === 1) {
            runtime.send({ id, ok: false, error: 'Write unavailable' });
        } else {
            version += 1;
            runtime.send({ id, ok: true, data: null });
        }
    }
    runtime.listen((event) => {
        const command = commandSchema.parse(event.data);
        if (command.type !== 'request') return;
        if (command.method === 'POST') {
            write(command.id);
        } else if (command.binary === true) {
            counts.images += 1;
            runtime.send({ id: command.id, ok: true, data: new Blob([String(version)], { type: 'image/png' }) });
        } else {
            counts.reads += 1;
            runtime.send({ id: command.id, ok: true, data: { version } });
        }
    });
    return counts;
}

type Counts = ReturnType<typeof servePhotos>;

async function photoControls(runtime: Runtime, counts: Counts) {
    await vi.waitFor(() => expect(runtime.mount.querySelectorAll('img[src^="blob:"]')).toHaveLength(3));
    expect(counts.images).toBe(1);
    expect(counts.reads).toBe(1);
    const before = [...runtime.mount.querySelectorAll('img')].map((image) => image.getAttribute('src'));
    const update = runtime.mount.querySelector('button');
    if (!update) throw new Error('Expected update action');
    const user = userEvent.setup();
    return { update, user, before };
}

type Controls = Awaited<ReturnType<typeof photoControls>>;

async function failUpdate(runtime: Runtime, counts: Counts, { update, user, before }: Controls) {
    // Act
    await user.click(update);
    await vi.waitFor(() => {
        expect(counts.writes).toBe(1);
        expect(update.hasAttribute('aria-busy')).toBe(false);
    });

    // Assert
    expect(counts.images).toBe(1);
    expect(counts.reads).toBe(1);
    expect(runtime.mount.textContent).toContain('Version 1');
    expect([...runtime.mount.querySelectorAll('img')].map((image) => image.getAttribute('src'))).toEqual(before);
}

async function retryUpdate(runtime: Runtime, counts: Counts, { update, user, before }: Controls) {
    await user.click(update);
    await vi.waitFor(() => {
        expect(counts.images).toBe(2);
        expect(counts.reads).toBe(2);
        expect(runtime.mount.textContent).toContain('Version 2');
        expect(runtime.mount.querySelectorAll('img')).toHaveLength(3);
        expect([...runtime.mount.querySelectorAll('img')].map((image) => image.getAttribute('src'))).not.toEqual(
            before
        );
    });
}

it('shares scoped image and file bytes without colliding with JSON and refreshes only after successful writes', async () => {
    // Arrange
    using runtime = await initializeRuntime(`export default function View() {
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
    using photos = photoUrls();
    const counts = servePhotos(runtime);
    const controls = await photoControls(runtime, counts);

    // Act
    await failUpdate(runtime, counts, controls);
    await retryUpdate(runtime, counts, controls);

    // Assert
    expect(photos.revoke.mock.calls.map(([url]) => url)).toEqual(expect.arrayContaining(controls.before));
    expect(runtime.mount.querySelector('[aria-label="Attachment"] img')?.getAttribute('src')).not.toBe(
        controls.before[2]
    );
    checkReleasedPhotos(photos);
});

function checkReleasedPhotos(photos: ReturnType<typeof photoUrls>) {
    window.dispatchEvent(new Event('pagehide'));
    expect(photos.revoke).toHaveBeenCalledTimes(photos.urls.length);
    expect(new Set(photos.revoke.mock.calls.map(([url]) => url))).toEqual(new Set(photos.urls));
}

it('rejects non-Blob binary replies before they reach file renderers', async () => {
    // Arrange
    const runtime = await initializeRuntime(`export default function View() {
        return <><Image src="/api/photo" alt="Photo" /><FileViewer src="/api/report" title="Report" /></>;
    }`);
    const create = vi.spyOn(URL, 'createObjectURL');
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
        runtime[Symbol.dispose]();
        create.mockRestore();
    }
});

function observeFileCleanup() {
    // Observe real unmount cleanup without keeping the authored tree alive.
    const cleaned = vi.fn<(event: Event) => void>();
    window.addEventListener('authored-cleanup', cleaned);
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:inline-file');
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(noop);
    return {
        cleaned,
        revoke,
        [Symbol.dispose]() {
            create.mockRestore();
            revoke.mockRestore();
            window.removeEventListener('authored-cleanup', cleaned);
        }
    };
}

async function deliverReport(runtime: Runtime, cleanup: ReturnType<typeof observeFileCleanup>) {
    const observed: { request?: { id: number } } = {};
    runtime.listen((event) => {
        const command = commandSchema.parse(event.data);
        if (command.type === 'request' && command.path === '/api/report') {
            observed.request = command;
        }
    });
    await vi.waitFor(() => expect(observed.request).toBeDefined());
    if (!observed.request) throw new Error('Expected a scoped file request');
    runtime.send({ id: observed.request.id, ok: true, data: new Blob(['image'], { type: 'image/png' }) });
    await vi.waitFor(() => expect(runtime.mount.querySelector('img')?.getAttribute('src')).toBe('blob:inline-file'));
    expect(cleanup.cleaned).not.toHaveBeenCalled();
}

it('renders file bytes inside the View and releases them with authored effects on pagehide', async () => {
    // Arrange
    using runtime = await initializeRuntime(`export default function View() {
        useEffect(() => () => window.dispatchEvent(new Event('authored-cleanup')), []);
        return <FileViewer src="/api/report" title="Report" />;
    }`);
    using cleanup = observeFileCleanup();

    const close = vi.spyOn(runtime.channel.port1, 'close');
    try {
        // Act
        await deliverReport(runtime, cleanup);
        window.dispatchEvent(new Event('pagehide'));

        // Closing the View must release displayed bytes before revoking its capabilities.
        expect(cleanup.cleaned).toHaveBeenCalledOnce();
        expect(cleanup.revoke).toHaveBeenCalledExactlyOnceWith('blob:inline-file');
        expect(cleanup.revoke.mock.invocationCallOrder[0]).toBeLessThan(close.mock.invocationCallOrder[0]);
    } finally {
        close.mockRestore();
    }
});
