// @vitest-environment happy-dom
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { $ } from 'bun';
import { expect, it, vi } from 'vitest';

import { commandSchema } from '@/views/protocol';

import { runtimeSession } from './runtime-fixture';

async function buildRuntime() {
    const cacheDirectory = path.resolve(import.meta.dirname, '../../node_modules/.cache');
    await mkdir(cacheDirectory, { recursive: true });
    const directory = await mkdtemp(path.join(cacheDirectory, 'longlink-views-'));

    try {
        await $`NODE_ENV=production bun run build:views ${directory}`
            .cwd(path.resolve(import.meta.dirname, '../..'))
            .quiet();

        return {
            url: pathToFileURL(path.join(directory, 'entry.js')).href,
            async [Symbol.asyncDispose]() {
                await rm(directory, { recursive: true, force: true });
            }
        };
    } catch (error) {
        await rm(directory, { recursive: true, force: true });
        throw error;
    }
}

function observeTeardown() {
    const settled = vi.fn<(event: Event) => void>();
    const unmounted = vi.fn<(event: Event) => void>();

    window.addEventListener('packaged-request-settled', settled);
    window.addEventListener('packaged-view-unmounted', unmounted);

    return {
        settled,
        unmounted,
        [Symbol.dispose]() {
            window.removeEventListener('packaged-request-settled', settled);
            window.removeEventListener('packaged-view-unmounted', unmounted);
        }
    };
}

function serveOrders(channel: MessageChannel) {
    const requests: string[] = [];

    channel.port2.addEventListener('message', (event: MessageEvent<unknown>) => {
        const command = commandSchema.parse(event.data);
        if (command.type !== 'request') return;
        requests.push(command.path);
        if (command.path === '/api/orders') {
            channel.port2.postMessage({ id: command.id, ok: true, data: { name: 'Packaged order' } });
        }
    });
    channel.port2.start();

    return requests;
}

const source = `export default function View() {
    const [data] = useApi('/api/orders');
    const form = useForm('/api/pending');
    useEffect(() => {
        form.submit().catch(error => window.dispatchEvent(
            new CustomEvent('packaged-request-settled', { detail: error.message })
        ));
        return () => window.dispatchEvent(new Event('packaged-view-unmounted'));
    }, []);
    return <Text>{data.name}</Text>;
}`;

it('starts the emitted runtime, renders a host response, and releases pending work on teardown', async () => {
    // Arrange
    await using bundle = await buildRuntime();
    using events = observeTeardown();
    using runtime = runtimeSession('packaged-runtime-session');
    const requests = serveOrders(runtime.channel);

    // Act
    await runtime.initialize(bundle.url, source);

    // Assert
    await vi.waitFor(() => {
        expect(runtime.mount.textContent).toBe('Packaged order');
        expect(requests).toContain('/api/pending');
    });

    // Act
    window.dispatchEvent(new Event('pagehide'));

    // Assert
    await vi.waitFor(() =>
        expect(events.settled).toHaveBeenCalledWith(expect.objectContaining({ detail: 'View closed' }))
    );
    expect(events.unmounted).toHaveBeenCalledOnce();
    expect(runtime.mount.childNodes).toHaveLength(0);
}, 60_000);
