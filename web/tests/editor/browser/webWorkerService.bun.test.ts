import { afterAll, expect, test, vi } from 'bun:test';
import { Window } from 'happy-dom';
import { CancellationError } from '@/base/common/errors';
import { URI } from '@/base/common/uri';

const window = new Window();
vi.stubGlobal('window', window);
afterAll(() => {
    vi.unstubAllGlobals();
    window.close();
});
const { WebWorkerService } = await import('@/platform/webWorker/browser/webWorkerServiceImpl');
const service = new WebWorkerService();

interface WorkerMethods {
    $ping(): Promise<string>;
    $wait(): Promise<void>;
}

function createClient(source: string) {
    return service.createWorkerClient<WorkerMethods>({
        label: 'test',
        esmModuleLocation: URI.parse(`data:text/javascript,${encodeURIComponent(`${source}\n//`)}`)
    });
}

test('a rejected module import reaches calls waiting for worker initialization', async () => {
    const client = createClient(`throw new Error("failed to load module")`);
    try {
        await expect(client.proxy.$ping()).rejects.toThrow('failed to load module');
        await expect(client.getChannel<WorkerMethods>('other').$ping()).rejects.toThrow('failed to load module');
    } finally {
        client.dispose();
    }
});

test('disposal before readiness cancels queued calls and terminates the worker immediately', async () => {
    using terminate = vi.spyOn(Worker.prototype, 'terminate');
    using revoke = vi.spyOn(URL, 'revokeObjectURL');
    const client = createClient('await new Promise(() => {})');
    const pending = client.proxy.$ping();

    client.dispose();

    expect(terminate).toHaveBeenCalledTimes(1);
    expect(revoke).toHaveBeenCalledTimes(1);
    await expect(pending).rejects.toBeInstanceOf(CancellationError);
});

test('disposal cancels in-flight and future calls after a successful handshake', async () => {
    const client = createClient(`
        globalThis.onmessage = ({data}) => {
            if (data !== '-please-ignore-') throw new Error('expected bootstrap message');
            globalThis.onmessage = ({data}) => {
                if (data.method !== '$wait') {
                    postMessage({type: 1, vsWorker: data.vsWorker, seq: data.req, res: 'pong'});
                }
            };
        };
    `);
    const pending = client.getChannel<WorkerMethods>('other').$wait();
    expect(await client.proxy.$ping()).toBe('pong');

    client.dispose();

    await expect(pending).rejects.toBeInstanceOf(CancellationError);
    await expect(client.proxy.$ping()).rejects.toBeInstanceOf(CancellationError);
});
