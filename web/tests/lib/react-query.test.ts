// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import { CancelledError, QueryObserver } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';
import { z } from 'zod';

import { ApiError } from '@/lib/api';
import { apiQueryOptions, createQueryRuntime } from '@/lib/react-query';

type Runtime = ReturnType<typeof createQueryRuntime>;

const identityKey = ['api', '/api/v1/me'];
const privateKey = ['api', '/api/v1/organizations'];
const pendingKey = ['api', '/api/v1/organizations/private-id/members'];
const runtimeKey = ['preferences', 'theme'];
function startPrivate(runtime: Runtime) {
    const observed: { pendingSignal?: AbortSignal } = {};

    const { promise: response, resolve: release } = Promise.withResolvers<string[]>();

    runtime.client.setQueryData(identityKey, { id: 'account-a' });
    runtime.client.setQueryData(privateKey, ['private-a']);
    runtime.client.setQueryData(runtimeKey, 'runtime');
    const pending = Promise.allSettled([
        runtime.client.query({
            queryKey: pendingKey,
            retry: false,
            queryFn: async ({ signal }) => {
                observed.pendingSignal = signal;

                return response;
            }
        })
    ]);
    return {
        observed,
        pending,
        async [Symbol.asyncDispose]() {
            runtime.client.clear();
            release(['late-private-a']);
            await pending;
        }
    };
}

async function switchIdentity(runtime: Runtime, { observed, pending }: ReturnType<typeof startPrivate>) {
    expect(observed.pendingSignal?.aborted).toBe(false);
    expect(runtime.client.getQueryState(pendingKey)?.fetchStatus).toBe('fetching');

    // Act
    runtime.client.setQueryData(identityKey, { id: 'account-b' });

    // Assert
    await vi.waitFor(() => {
        expect(observed.pendingSignal?.aborted).toBe(true);
        expect(runtime.client.getQueryState(privateKey)).toBeUndefined();
        expect(runtime.client.getQueryState(pendingKey)).toBeUndefined();
    });
    const [result] = await pending;
    expect(result.status === 'rejected' && result.reason instanceof CancelledError).toBe(true);
    expect(runtime.client.getQueryData(identityKey)).toEqual({ id: 'account-b' });
    expect(runtime.client.getQueryData(runtimeKey)).toBe('runtime');
}

it('automatically cancels and removes prior-account API queries when a new identity is published', async () => {
    // Arrange
    const runtime = createQueryRuntime(vi.fn<() => void>(), vi.fn<() => void>());
    await using account = startPrivate(runtime);
    await switchIdentity(runtime, account);
});

function sessionQueries() {
    const messages: string[] = [];
    const runtime = createQueryRuntime((message) => {
        messages.push(message);
    }, vi.fn<() => void>());
    const identityOptions = apiQueryOptions('/api/v1/me', z.object({ id: z.string() }).nullable());
    const observer = new QueryObserver(runtime.client, identityOptions);
    return {
        runtime,
        messages,
        observer,
        [Symbol.dispose]() {
            observer.destroy();
            runtime.client.clear();
        }
    };
}

type Session = ReturnType<typeof sessionQueries>;

function mockSession() {
    return vi
        .spyOn(globalThis, 'fetch')
        .mockRejectedValue(new Error('Unexpected session request'))
        .mockResolvedValueOnce(Response.json({ detail: 'Anonymous' }, { status: 401 }))
        .mockResolvedValueOnce(Response.json({ id: 'account-a' }))
        .mockResolvedValueOnce(Response.json({ detail: 'Resource credentials expired' }, { status: 401 }))
        .mockResolvedValueOnce(Response.json({ id: 'account-a' }))
        .mockResolvedValueOnce(Response.json({ detail: 'Session expired' }, { status: 401 }));
}

async function signIn({ runtime, observer }: Session) {
    await vi.waitFor(() => expect(observer.getCurrentResult().data).toBeNull());
    await observer.refetch();
    await vi.waitFor(() => expect(observer.getCurrentResult().isSuccess).toBe(true));
    runtime.client.setQueryData(privateKey, ['private-a']);
}

async function denyResource({ runtime, observer, messages }: Session, transport: ReturnType<typeof mockSession>) {
    // Act
    const protectedOptions = apiQueryOptions('/api/v1/protected', z.object({ id: z.string() }));
    const resource = runtime.client.query(protectedOptions);

    // Assert
    await expect(resource).rejects.toBeInstanceOf(ApiError);
    await expect(resource).rejects.toMatchObject({ status: 401, message: 'Resource credentials expired' });
    await vi.waitFor(() => {
        expect(transport.mock.calls.map(([input]) => (input instanceof Request ? input.url : String(input)))).toEqual([
            'http://localhost/api/v1/me',
            'http://localhost/api/v1/me',
            'http://localhost/api/v1/protected',
            'http://localhost/api/v1/me'
        ]);
        expect(observer.getCurrentResult().fetchStatus).toBe('idle');
    });
    expect(observer.getCurrentResult().data).toEqual({ id: 'account-a' });
    expect(runtime.client.getQueryData(privateKey)).toEqual(['private-a']);
    expect(messages).toEqual(['Resource credentials expired']);
}

async function expireSession({ runtime, observer, messages }: Session, transport: ReturnType<typeof mockSession>) {
    // Act
    const identity = observer.refetch({ throwOnError: true });

    // Assert
    await expect(identity).rejects.toBeInstanceOf(ApiError);
    await expect(identity).rejects.toMatchObject({ status: 401, message: 'Session expired' });
    await vi.waitFor(() => {
        expect(observer.getCurrentResult().data).toBeNull();
        expect(runtime.client.getQueryState(privateKey)).toBeUndefined();
    });
    expect(transport).toHaveBeenCalledTimes(5);
    expect(messages).toEqual(['Resource credentials expired']);
}

it('revalidates resource 401s without losing a valid session, but clears private data on an identity 401', async () => {
    // Arrange
    using transport = mockSession();
    using session = sessionQueries();
    const unsubscribe = session.observer.subscribe(vi.fn<() => void>());
    try {
        await signIn(session);
        await denyResource(session, transport);
        await expireSession(session, transport);
    } finally {
        unsubscribe();
    }
});
