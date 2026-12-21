// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import { z } from 'zod';
import { ApiError } from '@/lib/api';
import { it, expect, vi } from 'vitest';
import { apiQueryOptions, createQueryRuntime } from '@/lib/react-query';
import { QueryObserver, isCancelledError } from '@tanstack/react-query';

it('automatically cancels and removes prior-account API queries when a new identity is published', async () => {
    // Arrange
    const runtime = createQueryRuntime(
        () => undefined,
        true,
        () => undefined
    );
    const identityKey = ['api', '/api/v1/me'];
    const privateKey = ['api', '/api/v1/organizations'];
    const pendingKey = ['api', 'solution-view', '/api/v1/solutions/private-id/proxy/views.json', 'index.jsx'];
    const runtimeKey = ['view-runtime', 'version'];
    const publicKeys = [
        apiQueryOptions('/api/v1/public/solutions?page=1', z.string().array()).queryKey,
        ['api', '/api/v1/public/solutions/public-id'],
        ['api', '/api/v1/public/solutions/public-id/proxy/views.json'],
        ['api', 'solution-view', '/api/v1/public/solutions/public-id/proxy/views.json', 'index.jsx']
    ];
    const publicSignals: AbortSignal[] = [];
    let releasePublic: ((data: string[]) => void) | undefined;
    const publicResponse = new Promise<string[]>((resolve) => {
        releasePublic = resolve;
    });
    const publicObservers = publicKeys.map(
        (queryKey) =>
            new QueryObserver(runtime.client, {
                queryKey,
                retry: false,
                queryFn: async ({ signal }) => {
                    publicSignals.push(signal);

                    return publicResponse;
                }
            })
    );
    const unsubscribePublic = publicObservers.map((observer) => observer.subscribe(() => undefined));
    let pendingSignal: AbortSignal | undefined;
    let release: ((data: string[]) => void) | undefined;

    const response = new Promise<string[]>((resolve) => {
        release = resolve;
    });

    let pending: Promise<[PromiseSettledResult<string[]>]> | undefined;

    try {
        runtime.client.setQueryData(identityKey, { id: 'account-a' });
        runtime.client.setQueryData(privateKey, ['private-a']);
        runtime.client.setQueryData(runtimeKey, 'runtime');
        pending = Promise.allSettled([
            runtime.client.fetchQuery({
                queryKey: pendingKey,
                retry: false,
                queryFn: async ({ signal }) => {
                    pendingSignal = signal;

                    return response;
                }
            })
        ]);
        expect(pendingSignal?.aborted).toBe(false);
        expect(runtime.client.getQueryState(pendingKey)?.fetchStatus).toBe('fetching');

        // Act
        runtime.client.setQueryData(identityKey, { id: 'account-b' });

        // Assert
        await vi.waitFor(() => {
            expect(pendingSignal?.aborted).toBe(true);
            expect(runtime.client.getQueryState(privateKey)).toBeUndefined();
            expect(runtime.client.getQueryState(pendingKey)).toBeUndefined();
        });
        const [result] = await pending;
        expect(result.status === 'rejected' && isCancelledError(result.reason)).toBe(true);
        expect(runtime.client.getQueryData(identityKey)).toEqual({ id: 'account-b' });
        expect(runtime.client.getQueryData(runtimeKey)).toBe('runtime');
        expect(publicSignals.every((signal) => !signal.aborted)).toBe(true);
        expect(publicObservers.every((observer) => observer.getCurrentResult().fetchStatus === 'fetching')).toBe(true);
        releasePublic?.(['public-data']);
        await vi.waitFor(() =>
            expect(publicObservers.map((observer) => observer.getCurrentResult().data)).toEqual(
                publicKeys.map(() => ['public-data'])
            )
        );
    } finally {
        unsubscribePublic.forEach((unsubscribe) => unsubscribe());
        publicObservers.forEach((observer) => observer.destroy());
        releasePublic?.(['public-data']);
        runtime.client.clear();
        release?.(['late-private-a']);
        await pending;
    }
});

it('revalidates resource 401s without losing a valid session, but clears private data on an identity 401', async () => {
    // Arrange
    const messages: string[] = [];
    const runtime = createQueryRuntime(
        (message) => {
            messages.push(message);
        },
        true,
        () => undefined
    );
    const identityOptions = apiQueryOptions('/api/v1/me', z.object({ id: z.string() }).nullable());
    const privateKey = ['api', '/api/v1/organizations'];
    const publicKey = apiQueryOptions('/api/v1/public/solutions', z.string().array()).queryKey;
    let publicSignal: AbortSignal | undefined;
    let releasePublic: ((data: string[]) => void) | undefined;
    const publicResponse = new Promise<string[]>((resolve) => {
        releasePublic = resolve;
    });
    const publicObserver = new QueryObserver(runtime.client, {
        queryKey: publicKey,
        retry: false,
        queryFn: async ({ signal }) => {
            publicSignal = signal;

            return publicResponse;
        }
    });
    const unsubscribePublic = publicObserver.subscribe(() => undefined);

    const transport = vi
        .spyOn(globalThis, 'fetch')
        .mockRejectedValue(new Error('Unexpected session request'))
        .mockResolvedValueOnce(Response.json({ detail: 'Anonymous' }, { status: 401 }))
        .mockResolvedValueOnce(Response.json({ id: 'account-a' }))
        .mockResolvedValueOnce(Response.json({ detail: 'Resource credentials expired' }, { status: 401 }))
        .mockResolvedValueOnce(Response.json({ id: 'account-a' }))
        .mockResolvedValueOnce(Response.json({ detail: 'Session expired' }, { status: 401 }));

    const observer = new QueryObserver(runtime.client, identityOptions);
    let unsubscribe: (() => void) | undefined;

    try {
        unsubscribe = observer.subscribe(() => undefined);
        await vi.waitFor(() => expect(observer.getCurrentResult().data).toBeNull());
        expect(publicSignal?.aborted).toBe(false);
        expect(publicObserver.getCurrentResult().fetchStatus).toBe('fetching');
        await observer.refetch();
        await vi.waitFor(() => expect(observer.getCurrentResult().isSuccess).toBe(true));
        runtime.client.setQueryData(privateKey, ['private-a']);

        // Act
        const resource = runtime.client.fetchQuery(apiQueryOptions('/api/v1/protected', z.object({ id: z.string() })));

        // Assert
        await expect(resource).rejects.toBeInstanceOf(ApiError);
        await expect(resource).rejects.toMatchObject({ status: 401, message: 'Resource credentials expired' });
        await vi.waitFor(() => {
            expect(
                transport.mock.calls.map(([input]) => (input instanceof Request ? input.url : String(input)))
            ).toEqual([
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
        expect(publicSignal?.aborted).toBe(false);
        expect(publicObserver.getCurrentResult().fetchStatus).toBe('fetching');
        releasePublic?.(['public-data']);
        await vi.waitFor(() => expect(publicObserver.getCurrentResult().data).toEqual(['public-data']));
    } finally {
        unsubscribePublic();
        publicObserver.destroy();
        releasePublic?.(['public-data']);
        unsubscribe?.();
        observer.destroy();
        runtime.client.clear();
        transport.mockRestore();
    }
});

it('reports a polling incident once until success resets it, even beyond generic message deduplication', async () => {
    // Arrange
    const messages: string[] = [];
    const runtime = createQueryRuntime(
        (message) => {
            messages.push(message);
        },
        false,
        () => undefined
    );
    const clock = vi.spyOn(Date, 'now').mockReturnValue(10_000);
    const firstFailure = new ApiError('Deployment unavailable', 503);
    const repeatedFailure = new ApiError('Deployment unavailable', 503);
    const recurringFailure = new ApiError('Deployment unavailable', 503);

    const queryFn = vi
        .fn<() => Promise<string>>()
        .mockRejectedValueOnce(firstFailure)
        .mockRejectedValueOnce(repeatedFailure)
        .mockResolvedValueOnce('ready')
        .mockRejectedValueOnce(recurringFailure);

    const queryKey = ['api', '/api/v1/deployment'];
    const options = { queryKey, queryFn, retry: false, staleTime: 0, meta: { polling: true } };

    try {
        // Act / Assert
        await expect(runtime.client.fetchQuery(options)).rejects.toBe(firstFailure);
        expect(messages).toEqual(['Deployment unavailable']);

        clock.mockReturnValue(16_000);
        await expect(runtime.client.fetchQuery(options)).rejects.toBe(repeatedFailure);
        expect(messages).toEqual(['Deployment unavailable']);

        clock.mockReturnValue(22_000);
        await expect(runtime.client.fetchQuery(options)).resolves.toBe('ready');
        expect(messages).toEqual(['Deployment unavailable']);

        clock.mockReturnValue(28_000);
        await expect(runtime.client.fetchQuery(options)).rejects.toBe(recurringFailure);
        expect(messages).toEqual(['Deployment unavailable', 'Deployment unavailable']);
    } finally {
        runtime.client.clear();
        clock.mockRestore();
    }
});
