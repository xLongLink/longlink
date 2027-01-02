import { afterEach, expect, mock, spyOn, test } from 'bun:test';

import sinon from 'sinon';

import { createServers } from '@/site/workspaces/servers';

const device = {
    id: '0bc9e148-8db3-496f-98b5-2371f903b935',
    name: 'Desktop',
    status: 'offline',
    online: false,
    projects: []
};

afterEach(() => {
    sinon.restore();
});

test('sidebar and dialog share polling, including the last result during outages, until both leave', async () => {
    const clock = sinon.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const pending = Promise.withResolvers<Response>();
    using fetch = spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(Response.json([device]))
        .mockResolvedValueOnce(new Response(null, { status: 503 }))
        .mockReturnValueOnce(pending.promise);
    const unauthorized = mock();
    const servers = createServers(() => 'alice', unauthorized);
    const sidebar: unknown[] = [];
    const dialog: unknown[] = [];
    expect(fetch).not.toHaveBeenCalled();

    const closeSidebar = servers.subscribe((state) => sidebar.push(state));
    expect(new Headers(fetch.mock.calls[0][1]?.headers).get('X-LongLink-Account')).toBe('alice');
    await clock.tickAsync(10000);
    const closeDialog = servers.subscribe((state) => dialog.push(state));

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(unauthorized).not.toHaveBeenCalled();
    expect(sidebar.at(-1)).toEqual({ servers: [device], failed: true });
    expect(dialog).toEqual([{ servers: [device], failed: true }]);
    closeSidebar();
    await clock.tickAsync(10000);
    const signal = fetch.mock.calls[2][1]?.signal;
    expect(signal?.aborted).toBe(false);
    closeDialog();
    expect(signal?.aborted).toBe(true);
    pending.resolve(Response.json([]));
    await clock.tickAsync(20000);
    expect(fetch).toHaveBeenCalledTimes(3);
});

test('a 401 clears devices before reconciliation and retries every 10 seconds for the same user', async () => {
    const clock = sinon.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    using fetch = spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(Response.json([device]))
        .mockResolvedValueOnce(new Response(null, { status: 401 }))
        .mockResolvedValueOnce(new Response(null, { status: 401 }))
        .mockResolvedValueOnce(Response.json([]));
    let latest: unknown;
    const reconciliations: unknown[] = [];
    const servers = createServers(
        () => 'alice',
        () => reconciliations.push(latest)
    );
    const close = servers.subscribe((state) => (latest = state));
    await clock.tickAsync(1);
    expect(latest).toEqual({ servers: [device], failed: false });

    await clock.tickAsync(9999);

    expect(reconciliations).toEqual([{ failed: true }]);
    expect(latest).toEqual({ failed: true });
    await clock.tickAsync(9999);
    expect(fetch).toHaveBeenCalledTimes(2);
    await clock.tickAsync(1);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(reconciliations).toEqual([{ failed: true }, { failed: true }]);
    await clock.tickAsync(10000);
    expect(latest).toEqual({ servers: [], failed: false });
    expect(reconciliations).toHaveLength(2);
    close();
});

test('leaving during account reconciliation cancels the retry', async () => {
    const clock = sinon.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    using fetch = spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(null, { status: 401 }));
    const servers = createServers(
        () => 'alice',
        () => close()
    );
    const close = servers.subscribe(() => {});

    await clock.tickAsync(20000);

    expect(fetch).toHaveBeenCalledTimes(1);
});

test('revocation removes the workstation in both views and supersedes an outstanding refresh', async () => {
    const clock = sinon.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const pending = Promise.withResolvers<Response>();
    using fetch = spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(Response.json([device]))
        .mockReturnValueOnce(pending.promise)
        .mockResolvedValueOnce(new Response(null, { status: 204 }))
        .mockResolvedValueOnce(Response.json([]));
    const servers = createServers(() => 'alice', mock());
    let sidebar: unknown;
    let dialog: unknown;
    const closeSidebar = servers.subscribe((state) => (sidebar = state.servers));
    const closeDialog = servers.subscribe((state) => (dialog = state.servers));
    await clock.tickAsync(10000);
    expect(sidebar).toEqual([device]);
    expect(dialog).toEqual([device]);

    await servers.revoke(device.id, new AbortController().signal);

    expect(sidebar).toEqual([]);
    expect(dialog).toEqual([]);
    expect(fetch.mock.calls[1][1]?.signal?.aborted).toBe(true);
    pending.resolve(Response.json([device]));
    await clock.tickAsync(1);
    expect(sidebar).toEqual([]);
    expect(dialog).toEqual([]);
    await clock.tickAsync(10000);
    expect(fetch).toHaveBeenCalledTimes(4);
    closeSidebar();
    closeDialog();
});

test.each([200, 401])('reopening after lock starts empty and ignores a late %i response', async (status) => {
    const clock = sinon.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const pending = Promise.withResolvers<Response>();
    using fetch = spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(Response.json([device]))
        .mockReturnValueOnce(pending.promise)
        .mockResolvedValueOnce(Response.json([]));
    const unauthorized = mock();
    const servers = createServers(() => 'alice', unauthorized);
    const seen: unknown[] = [];
    const leave = servers.subscribe(() => {});
    await clock.tickAsync(10000);

    leave();
    const close = servers.subscribe((state) => seen.push(state.servers));
    pending.resolve(Response.json([device], { status }));
    await clock.tickAsync(1);

    expect(fetch.mock.calls[1][1]?.signal?.aborted).toBe(true);
    expect(unauthorized).not.toHaveBeenCalled();
    expect(seen).toEqual([undefined, []]);
    close();
});

test('a late revocation from a closed dialog cannot cancel a new refresh', async () => {
    const clock = sinon.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const deletion = Promise.withResolvers<Response>();
    const refresh = Promise.withResolvers<Response>();
    using fetch = spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(Response.json([device]))
        .mockReturnValueOnce(deletion.promise)
        .mockReturnValueOnce(refresh.promise);
    const servers = createServers(() => 'alice', mock());
    const dialog = new AbortController();
    const leave = servers.subscribe(() => {});
    await clock.tickAsync(1);

    const revoked = servers.revoke(device.id, dialog.signal);
    dialog.abort();
    leave();
    let latest: unknown;
    const close = servers.subscribe((state) => (latest = state.servers));
    deletion.resolve(new Response(null, { status: 204 }));
    await revoked;
    refresh.resolve(Response.json([device]));
    await clock.tickAsync(1);

    expect(fetch.mock.calls[2][1]?.signal?.aborted).toBe(false);
    expect(latest).toEqual([device]);
    close();
});
