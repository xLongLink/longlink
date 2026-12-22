// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import { QueryClient } from '@tanstack/react-query';
import { act } from 'react';
import { expect, it, vi } from 'vitest';

import { ApiErrorContext } from '@/lib/errors';
import { zCurrentUser } from '@/lib/generated/platform-api-v1/zod.gen';
import { useAuthenticatedUser, useUpdateUser } from '@/platform/hooks/use-user';

import { TestAccountProvider } from '../../platform/render';
import { withMounted } from '../../render';

const userKey = ['api', '/api/v1/me'];

const user = zCurrentUser.parse({
    id: '00000000-0000-4000-8000-000000000001',
    name: 'Owner',
    email: 'owner@example.com',
    avatar: 'owner.svg',
    administrator: false,
    theme: 'system'
});

const newerUser = zCurrentUser.parse({
    ...user,
    name: 'Refreshed Owner',
    email: 'refreshed@example.com',
    avatar: 'refreshed.svg',
    theme: 'light'
});

/** Reads the same authenticated context used by account consumers. */
function AccountSnapshot() {
    return <output aria-label="Account">{JSON.stringify(useAuthenticatedUser())}</output>;
}

/** Mounts independent profile controls against a live cache observer. */
function AccountControls() {
    const profile = useUpdateUser();
    const appearance = useUpdateUser();

    return (
        <TestAccountProvider account={user}>
            <button type="button" name="profile" onClick={() => profile.mutate({ name: 'Updated Owner' })}>
                Save name
            </button>
            <button type="button" name="appearance" onClick={() => appearance.mutate({ theme: 'dark' })}>
                Save appearance
            </button>
            <output aria-label="Appearance status">
                {appearance.status}:{appearance.isPaused ? 'queued' : 'active'}
            </output>
            <AccountSnapshot />
        </TestAccountProvider>
    );
}

function accountUpdates() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    const nameResponse = Promise.withResolvers<Response>();
    const appearanceResponse = Promise.withResolvers<Response>();
    const requests: Request[] = [];
    const snapshots: unknown[] = [];
    const unsubscribe = client.getQueryCache().subscribe((event) => {
        if (event.type === 'updated' && event.action.type === 'success') snapshots.push(event.query.state.data);
    });

    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);

        if (request.method !== 'PATCH' || new URL(request.url).pathname !== '/api/v1/me') {
            throw new Error(`Unexpected request: ${request.method} ${request.url}`);
        }

        requests.push(request);

        return requests.length === 1 ? nameResponse.promise : appearanceResponse.promise;
    });
    return {
        client,
        nameResponse,
        appearanceResponse,
        requests,
        snapshots,
        [Symbol.dispose]() {
            unsubscribe();
            transport.mockRestore();
        }
    };
}

const canonicalName = { ...user, name: 'Canonical Owner', avatar: 'canonical.svg' };
const preview = { ...canonicalName, theme: 'dark' };
const canonicalAppearance = { ...canonicalName, theme: 'light' };

type Updates = ReturnType<typeof accountUpdates>;

async function queueAppearance(output: HTMLElement, { client, requests, snapshots }: Updates) {
    // Act
    await act(async () => output.querySelector<HTMLButtonElement>('button[name="profile"]')?.click());
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    await act(async () => output.querySelector<HTMLButtonElement>('button[name="appearance"]')?.click());

    // Assert
    await vi.waitFor(() =>
        expect(output.querySelector('[aria-label="Appearance status"]')?.textContent).toBe('pending:queued')
    );
    expect(requests).toHaveLength(1);
    expect(await requests[0]?.clone().json()).toEqual({ name: 'Updated Owner' });
    expect(client.getQueryData(userKey)).toEqual(user);
    expect(output.querySelector('[aria-label="Account"]')?.textContent).toBe(JSON.stringify(user));
    expect(snapshots).toEqual([]);
}

async function publishName(output: HTMLElement, { client, requests, snapshots, nameResponse }: Updates) {
    // Act
    await act(async () => nameResponse.resolve(Response.json(canonicalName)));
    await vi.waitFor(() => expect(requests).toHaveLength(2));

    // Assert
    expect(await requests[1]?.clone().json()).toEqual({ theme: 'dark' });
    expect(snapshots).toEqual([canonicalName, preview]);
    expect(client.getQueryData(userKey)).toEqual(preview);
    await vi.waitFor(() =>
        expect(output.querySelector('[aria-label="Account"]')?.textContent).toBe(JSON.stringify(preview))
    );
}

async function publishAppearance(output: HTMLElement, { client, requests, snapshots, appearanceResponse }: Updates) {
    // Act
    await act(async () => appearanceResponse.resolve(Response.json(canonicalAppearance)));

    // Assert
    await vi.waitFor(() =>
        expect(output.querySelector('[aria-label="Appearance status"]')?.textContent).toBe('success:active')
    );
    expect(client.isMutating()).toBe(0);
    expect(requests).toHaveLength(2);
    expect(snapshots).toEqual([canonicalName, preview, canonicalAppearance]);
    expect(client.getQueryData(userKey)).toEqual(canonicalAppearance);
    expect(output.querySelector('[aria-label="Account"]')?.textContent).toBe(JSON.stringify(canonicalAppearance));
}

it('serializes independent account controls and publishes canonical responses before the next appearance preview', async () => {
    // Arrange
    using updates = accountUpdates();
    const { client, nameResponse, appearanceResponse } = updates;
    await withMounted(
        <ApiErrorContext value={vi.fn<() => void>()}>
            <AccountControls />
        </ApiErrorContext>,
        async (output) => {
            try {
                await queueAppearance(output, updates);
                await publishName(output, updates);
                await publishAppearance(output, updates);
            } finally {
                nameResponse.resolve(Response.json(user));
                appearanceResponse.resolve(Response.json(user));
                await vi.waitFor(() => expect(client.isMutating()).toBe(0));
            }
        },
        { client }
    );
});

async function previewAppearance(output: HTMLElement, client: QueryClient, requests: Request[]) {
    // Act
    await act(async () => output.querySelector<HTMLButtonElement>('button[name="appearance"]')?.click());
    await vi.waitFor(() => expect(requests).toHaveLength(1));

    // Assert
    const draft = { ...user, theme: 'dark' };
    expect(client.getQueryData(userKey)).toEqual(draft);
    await vi.waitFor(() =>
        expect(output.querySelector('[aria-label="Account"]')?.textContent).toBe(JSON.stringify(draft))
    );
}

function appearanceWrite() {
    const response = Promise.withResolvers<Response>();
    const requests: Request[] = [];
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        if (request.method !== 'PATCH' || new URL(request.url).pathname !== '/api/v1/me') {
            throw new Error(`Unexpected request: ${request.method} ${request.url}`);
        }
        requests.push(request);
        return response.promise;
    });
    return { response, requests, transport };
}

it.each([
    { behavior: 'rolls back appearance without losing profile fields', refresh: undefined, expected: user },
    {
        behavior: 'preserves a newer account snapshot instead of rolling it back',
        refresh: newerUser,
        expected: newerUser
    }
])('$behavior after a failed appearance save', async ({ refresh, expected }) => {
    // Arrange
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    const { response, requests, transport } = appearanceWrite();

    try {
        await withMounted(
            <ApiErrorContext value={vi.fn<() => void>()}>
                <AccountControls />
            </ApiErrorContext>,
            async (output) => {
                try {
                    await previewAppearance(output, client, requests);
                    // Act
                    await act(async () => {
                        if (refresh) client.setQueryData(userKey, refresh);
                        response.resolve(Response.json({ detail: 'Appearance could not be saved' }, { status: 500 }));
                    });

                    // Assert
                    await vi.waitFor(() =>
                        expect(output.querySelector('[aria-label="Appearance status"]')?.textContent).toBe(
                            'error:active'
                        )
                    );
                    expect(client.isMutating()).toBe(0);
                    expect(requests).toHaveLength(1);
                    expect(client.getQueryData(userKey)).toEqual(expected);
                    expect(output.querySelector('[aria-label="Account"]')?.textContent).toBe(JSON.stringify(expected));
                } finally {
                    response.resolve(Response.json(user));
                    await vi.waitFor(() => expect(client.isMutating()).toBe(0));
                }
            },
            { client }
        );
    } finally {
        transport.mockRestore();
    }
});
