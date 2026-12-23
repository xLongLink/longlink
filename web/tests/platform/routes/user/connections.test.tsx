// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import { QueryClient } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { act, Suspense } from 'react';
import { expect, it, vi } from 'vitest';

import { ApiProvider } from '@/components/api';
import { ApiErrorContext } from '@/lib/errors';
import { NotificationContext } from '@/lib/notifications';
import Connections from '@/platform/routes/user/connections';

import { mockFetch } from '../../../http';
import { waitForRender, withMounted } from '../../../render';

const metadata = {
    resource: 'https://platform.example/api/v1/mcp',
    scopes_supported: ['mcp'],
    authorization_servers: ['https://platform.example']
};

const solution = {
    id: '00000000-0000-4000-8000-000000000004',
    name: 'Orders',
    organization_id: '00000000-0000-4000-8000-000000000002',
    organization_name: 'Shop'
};

function connection() {
    return {
        id: crypto.randomUUID(),
        client_id: crypto.randomUUID(),
        client_name: 'Assistant',
        expires_at: '2030-01-01T00:00:00Z',
        organization_id: solution.organization_id,
        solution_ids: [crypto.randomUUID(), solution.id]
    };
}

function connectionSession() {
    const discovery = Promise.withResolvers<Response>();
    const token = connection();
    const reads = new Set<string>();
    const tokens = [token];
    const transport = mockFetch(async (request, path) => {
        reads.add(path);
        if (path === '/.well-known/oauth-protected-resource/api/v1/mcp') return await discovery.promise;
        if (path === '/api/v1/mcp/solutions') return Response.json([solution]);
        if (path === '/api/v1/mcp/tokens') return Response.json(tokens);
        if (request.method === 'DELETE' && path === `/api/v1/mcp/tokens/${token.id}`) {
            tokens.pop();
            return new Response(null, { status: 204 });
        }
        if (request.method === 'PATCH' && path === `/api/v1/mcp/tokens/${token.id}`) {
            Object.assign(token, await request.json());
            return new Response(null, { status: 204 });
        }
        throw new Error(`Unexpected request: ${path}`);
    });

    return {
        reads,
        token,
        discovery,
        [Symbol.dispose]() {
            discovery.resolve(new Response());
            transport.mockRestore();
        }
    };
}

it('loads access alongside discovery, updates grants and disconnects after removing the last Solution', async () => {
    // Arrange
    const events = userEvent.setup();
    using session = connectionSession();
    const { reads, discovery, token } = session;
    await withMounted(
        <ApiProvider platformSession>
            <Suspense fallback={null}>
                <Connections />
            </Suspense>
        </ApiProvider>,
        async (output) => {
            // Act
            await act(async () => {
                await vi.waitFor(() => {
                    expect(reads.has('/api/v1/mcp/tokens')).toBe(true);
                    expect(reads.has('/api/v1/mcp/solutions')).toBe(true);
                });
                discovery.resolve(Response.json(metadata));
            });
            await waitForRender(() => expect(output.textContent).toContain('Unavailable Solution'));
            const unavailable = output.querySelector('[role="checkbox"]');
            const save = output.querySelector<HTMLButtonElement>('button[type="submit"]');
            if (!unavailable || !save) throw new Error('Missing access controls');
            await act(async () => {
                await events.click(unavailable);
                await events.click(save);
            });

            // Assert
            await waitForRender(() => expect(output.textContent).not.toContain('Unavailable Solution'));
            expect(token.solution_ids).toEqual([solution.id]);
            expect(output.textContent).toContain('Orders');

            const remaining = output.querySelector('[role="checkbox"]');
            const submit = output.querySelector<HTMLButtonElement>('button[type="submit"]');
            if (!remaining || !submit) throw new Error('Missing remaining grant');
            await act(async () => events.click(remaining));
            await act(async () => events.click(submit));
            await waitForRender(() => expect(output.textContent).toContain('No connected apps.'));
        }
    );
});

it('lets another app save and finish while guarding the first app against duplicate saves', async () => {
    // Arrange
    const first = connection();
    const second = { ...connection(), client_name: 'Calendar' };
    const pending = Promise.withResolvers<Response>();
    const writes: string[] = [];
    const path = '/api/v1/mcp/tokens';
    using transport = mockFetch((request, url) => {
        if (url === '/.well-known/oauth-protected-resource/api/v1/mcp') return Response.json(metadata);
        if (url === '/api/v1/mcp/solutions') return Response.json([solution]);
        if (url === path) return Response.json([first, second]);
        if (request.method === 'PATCH') {
            writes.push(url);
            if (url === `${path}/${first.id}`) return pending.promise;
            if (url === `${path}/${second.id}`) return new Response(null, { status: 204 });
        }
        throw new Error(`Unexpected request: ${request.method} ${url}`);
    });

    await withMounted(
        <ApiProvider platformSession>
            <Suspense fallback={null}>
                <Connections />
            </Suspense>
        </ApiProvider>,
        async (output) => {
            await waitForRender(() => expect(output.querySelectorAll('form')).toHaveLength(2));
            const [saveFirst, saveSecond] = output.querySelectorAll<HTMLButtonElement>('button[type="submit"]');
            if (!saveFirst || !saveSecond) throw new Error('Missing access controls');

            // Act
            try {
                await act(async () => {
                    saveFirst.click();
                    saveFirst.click();
                });
                expect(saveFirst.disabled).toBe(true);
                expect(saveSecond.disabled).toBe(false);
                await act(async () => saveSecond.click());

                // Assert
                await waitForRender(() => expect(output.textContent).toContain('Access updated'));
                expect(writes).toEqual([`${path}/${first.id}`, `${path}/${second.id}`]);
                expect(saveSecond.disabled).toBe(false);
                expect(saveFirst.disabled).toBe(true);
            } finally {
                await act(async () => pending.resolve(new Response(null, { status: 204 })));
            }
            await waitForRender(() => expect(saveFirst.disabled).toBe(false));
        }
    );
});

it('keeps disconnect available during clipboard access and dismisses it when the app disappears', async () => {
    // Arrange
    const copy = Promise.withResolvers<void>();
    using clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockReturnValue(copy.promise);
    const client = new QueryClient({ defaultOptions: { queries: { refetchOnMount: false } } });
    const key = ['api', '/api/v1/mcp/tokens'];
    client.setQueryData(key, [connection()]);
    client.setQueryData(['api', '/api/v1/mcp/solutions'], [solution]);
    client.setQueryData(['api', '/.well-known/oauth-protected-resource/api/v1/mcp'], metadata);
    await withMounted(
        <ApiErrorContext value={vi.fn()}>
            <NotificationContext value={vi.fn()}>
                <Connections />
            </NotificationContext>
        </ApiErrorContext>,
        async (output) => {
            const buttons = [...output.querySelectorAll('button')];
            const copyUrl = buttons.find((button) => button.textContent === 'Copy MCP server URL');
            const disconnect = buttons.find((button) => button.textContent === 'Disconnect');
            if (!copyUrl || !disconnect) throw new Error('Expected connected app actions');

            // Act
            try {
                await act(async () => copyUrl.click());
                expect(copyUrl.disabled).toBe(true);
                await act(async () => disconnect.click());
                expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain('Assistant');
            } finally {
                await act(async () => copy.resolve());
            }
            await act(async () => {
                client.setQueryData(key, []);
            });

            // Assert
            await waitForRender(() => expect(output.textContent).toContain('No connected apps.'));
            expect(document.querySelector('[role="alertdialog"]')).toBeNull();
        },
        { client }
    );
});
