// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import userEvent from '@testing-library/user-event';
import { act, Suspense } from 'react';
import { expect, it, vi } from 'vitest';

import { ApiProvider } from '@/components/api';
import Connections from '@/platform/routes/user/connections';

import { withMounted } from '../../../render';

function connectionSession() {
    const discovery = Promise.withResolvers<Response>();
    const solution = {
        id: crypto.randomUUID(),
        name: 'Orders',
        organization_id: crypto.randomUUID(),
        organization_name: 'Shop'
    };
    const token = {
        id: crypto.randomUUID(),
        client_id: crypto.randomUUID(),
        client_name: 'Assistant',
        expires_at: '2030-01-01T00:00:00Z',
        organization_id: solution.organization_id,
        solution_ids: [crypto.randomUUID(), solution.id]
    };
    const reads = new Set<string>();
    const tokens = [token];
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        const path = new URL(request.url).pathname;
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
        solution,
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
    const { reads, discovery, token, solution } = session;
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
                discovery.resolve(
                    Response.json({
                        resource: 'https://platform.example/api/v1/mcp',
                        scopes_supported: ['mcp'],
                        authorization_servers: ['https://platform.example']
                    })
                );
            });
            await vi.waitFor(() => expect(output.textContent).toContain('Unavailable Solution'));
            const unavailable = output.querySelector('[role="checkbox"]');
            const save = output.querySelector<HTMLButtonElement>('button[type="submit"]');
            if (!unavailable || !save) throw new Error('Missing access controls');
            await act(async () => {
                await events.click(unavailable);
                await events.click(save);
            });

            // Assert
            await vi.waitFor(() => expect(output.textContent).not.toContain('Unavailable Solution'));
            expect(token.solution_ids).toEqual([solution.id]);
            expect(output.textContent).toContain('Orders');

            const remaining = output.querySelector('[role="checkbox"]');
            const submit = output.querySelector<HTMLButtonElement>('button[type="submit"]');
            if (!remaining || !submit) throw new Error('Missing remaining grant');
            await act(async () => events.click(remaining));
            await act(async () => events.click(submit));
            await vi.waitFor(() => expect(output.textContent).toContain('No connected apps.'));
        }
    );
});
