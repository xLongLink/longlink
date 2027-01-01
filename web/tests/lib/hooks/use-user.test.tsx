// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import { QueryClient } from '@tanstack/react-query';
import { mockFetch } from '@web/tests/http';
import { TestAccountProvider, user } from '@web/tests/platform/render';
import { waitForRender, withMounted } from '@web/tests/render';
import { act } from 'react';
import { expect, it } from 'vitest';

import { ApiErrorContext } from '@/lib/errors';
import { currentUserKey } from '@/lib/react-query';
import { useAuthenticatedUser, useUpdateUser } from '@/platform/hooks/use-user';

const newerUser = {
    ...user,
    name: 'Refreshed Owner',
    email: 'refreshed@example.com',
    avatar: 'refreshed.svg',
    theme: 'light'
} satisfies typeof user;

/** Mounts independent profile controls against a live cache observer. */
function AccountControls() {
    const profile = useUpdateUser();
    const appearance = useUpdateUser();

    return (
        <>
            <button type="button" name="profile" onClick={() => profile.mutate({ name: 'Updated Owner' })}>
                Save name
            </button>
            <button type="button" name="appearance" onClick={() => appearance.mutate({ theme: 'dark' })}>
                Save appearance
            </button>
            <output aria-label="Appearance status">
                {appearance.status}:{appearance.isPaused ? 'queued' : 'active'}
            </output>
            <output aria-label="Account">{JSON.stringify(useAuthenticatedUser())}</output>
        </>
    );
}

function accountUpdates() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    const nameResponse = Promise.withResolvers<Response>();
    const appearanceResponse = Promise.withResolvers<Response>();
    const requests: unknown[] = [];
    const errors: unknown[] = [];

    const transport = mockFetch(async (request, path) => {
        if (request.method !== 'PATCH' || path !== '/api/v1/me') {
            throw new Error(`Unexpected request: ${request.method} ${request.url}`);
        }

        const update = await request.json();
        requests.push(update);
        return 'name' in update ? nameResponse.promise : appearanceResponse.promise;
    });
    return {
        client,
        nameResponse,
        appearanceResponse,
        requests,
        errors,
        async mount(check: (output: HTMLElement) => Promise<void>) {
            await withMounted(
                <ApiErrorContext value={(error) => errors.push(error)}>
                    <TestAccountProvider>
                        <AccountControls />
                    </TestAccountProvider>
                </ApiErrorContext>,
                async (output) => {
                    try {
                        await check(output);
                    } finally {
                        nameResponse.resolve(Response.json(user));
                        appearanceResponse.resolve(Response.json(user));
                        await waitForRender(() => expect(client.isMutating()).toBe(0));
                    }
                },
                { client }
            );
        },
        [Symbol.dispose]() {
            transport.mockRestore();
        }
    };
}

const canonicalName = { ...user, name: 'Canonical Owner', avatar: 'canonical.svg' };
const preview = { ...canonicalName, theme: 'dark' };
const canonicalAppearance = { ...canonicalName, theme: 'light' };

type Updates = ReturnType<typeof accountUpdates>;

async function queueAppearance(output: HTMLElement, { client, requests }: Updates) {
    // Act
    await act(async () => output.querySelector<HTMLButtonElement>('button[name="profile"]')?.click());
    await waitForRender(() => expect(requests).toHaveLength(1));
    await act(async () => output.querySelector<HTMLButtonElement>('button[name="appearance"]')?.click());

    // Assert
    await waitForRender(() =>
        expect(output.querySelector('[aria-label="Appearance status"]')?.textContent).toBe('pending:queued')
    );
    expect(requests).toEqual([{ name: 'Updated Owner' }]);
    expect(client.getQueryData(currentUserKey)).toEqual(user);
    expect(output.querySelector('[aria-label="Account"]')?.textContent).toBe(JSON.stringify(user));
}

async function publishName(output: HTMLElement, { client, requests, nameResponse }: Updates) {
    // Act
    await act(async () => nameResponse.resolve(Response.json(canonicalName)));
    await waitForRender(() => expect(requests).toHaveLength(2));

    // Assert
    expect(requests[1]).toEqual({ theme: 'dark' });
    expect(client.getQueryData(currentUserKey)).toEqual(preview);
    await waitForRender(() =>
        expect(output.querySelector('[aria-label="Account"]')?.textContent).toBe(JSON.stringify(preview))
    );
}

async function publishAppearance(output: HTMLElement, { client, requests, appearanceResponse }: Updates) {
    // Act
    await act(async () => appearanceResponse.resolve(Response.json(canonicalAppearance)));

    // Assert
    await waitForRender(() =>
        expect(output.querySelector('[aria-label="Appearance status"]')?.textContent).toBe('success:active')
    );
    expect(client.isMutating()).toBe(0);
    expect(requests).toHaveLength(2);
    expect(client.getQueryData(currentUserKey)).toEqual(canonicalAppearance);
    expect(output.querySelector('[aria-label="Account"]')?.textContent).toBe(JSON.stringify(canonicalAppearance));
}

it('serializes independent account controls and publishes canonical responses before the next appearance preview', async () => {
    // Arrange
    using updates = accountUpdates();
    await updates.mount(async (output) => {
        await queueAppearance(output, updates);
        await publishName(output, updates);
        await publishAppearance(output, updates);
    });
});

it.each(['complete', 'pending'])('drops old profile writes when an account switch is %s', async (state) => {
    // Arrange
    using updates = accountUpdates();
    const { client, nameResponse, appearanceResponse, requests, errors } = updates;
    const replacement = { ...newerUser, id: '00000000-0000-4000-8000-000000000002' };
    await updates.mount(async (output) => {
        await queueAppearance(output, updates);

        // Act
        const refresh = Promise.withResolvers<typeof replacement>();
        const identity = client.fetchQuery({ queryKey: currentUserKey, queryFn: () => refresh.promise });
        if (state === 'complete') {
            refresh.resolve(replacement);
            await waitForRender(() =>
                expect(output.querySelector('[aria-label="Account"]')?.textContent).toBe(JSON.stringify(replacement))
            );
        }
        await act(async () => {
            nameResponse.resolve(Response.json(canonicalName));
            appearanceResponse.resolve(Response.json(canonicalAppearance));
        });
        await act(async () => {
            refresh.resolve(replacement);
            await identity;
        });

        // Assert
        await waitForRender(() => expect(client.isMutating()).toBe(0));
        expect(client.getQueryData(currentUserKey)).toEqual(replacement);
        expect(requests).toHaveLength(1);
        expect(errors).toEqual([]);
    });
});

async function previewAppearance(output: HTMLElement, { client, requests }: Updates) {
    // Act
    await act(async () => output.querySelector<HTMLButtonElement>('button[name="appearance"]')?.click());
    await waitForRender(() => expect(requests).toHaveLength(1));

    // Assert
    const draft = { ...user, theme: 'dark' };
    expect(client.getQueryData(currentUserKey)).toEqual(draft);
    await waitForRender(() =>
        expect(output.querySelector('[aria-label="Account"]')?.textContent).toBe(JSON.stringify(draft))
    );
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
    using updates = accountUpdates();
    const { client, requests, appearanceResponse, errors } = updates;
    await updates.mount(async (output) => {
        await previewAppearance(output, updates);
        // Act
        await act(async () => {
            if (refresh) client.setQueryData(currentUserKey, refresh);
            appearanceResponse.resolve(Response.json({ detail: 'Appearance could not be saved' }, { status: 500 }));
        });

        // Assert
        await waitForRender(() =>
            expect(output.querySelector('[aria-label="Appearance status"]')?.textContent).toBe('error:active')
        );
        expect(errors).toHaveLength(1);
        expect(requests).toHaveLength(1);
        expect(client.getQueryData(currentUserKey)).toEqual(expected);
        expect(output.querySelector('[aria-label="Account"]')?.textContent).toBe(JSON.stringify(expected));
    });
});
