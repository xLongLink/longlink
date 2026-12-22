// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import { expect, it, vi } from 'vitest';

import { ApiError } from '@/lib/api';
import { createQueryRuntime } from '@/lib/react-query';

function pollingFailures() {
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
    return { firstFailure, repeatedFailure, recurringFailure, options };
}

function pollDeployment() {
    const messages: string[] = [];
    const runtime = createQueryRuntime(
        (message) => {
            messages.push(message);
        },
        false,
        vi.fn<() => void>()
    );
    const clock = vi.spyOn(Date, 'now').mockReturnValue(10_000);
    return {
        runtime,
        messages,
        clock,
        ...pollingFailures(),
        [Symbol.dispose]() {
            runtime.client.clear();
            clock.mockRestore();
        }
    };
}

async function repeatFailure({
    runtime,
    options,
    firstFailure,
    repeatedFailure,
    messages,
    clock
}: ReturnType<typeof pollDeployment>) {
    // Act / Assert
    await expect(runtime.client.query(options)).rejects.toBe(firstFailure);
    expect(messages).toEqual(['Deployment unavailable']);

    clock.mockReturnValue(16_000);
    await expect(runtime.client.query(options)).rejects.toBe(repeatedFailure);
    expect(messages).toEqual(['Deployment unavailable']);
}

it('reports a polling incident once until success resets it, even beyond generic message deduplication', async () => {
    // Arrange
    using deployment = pollDeployment();
    const { runtime, messages, clock, options, recurringFailure } = deployment;
    await repeatFailure(deployment);

    clock.mockReturnValue(22_000);
    await expect(runtime.client.query(options)).resolves.toBe('ready');
    expect(messages).toEqual(['Deployment unavailable']);

    clock.mockReturnValue(28_000);
    await expect(runtime.client.query(options)).rejects.toBe(recurringFailure);
    expect(messages).toEqual(['Deployment unavailable', 'Deployment unavailable']);
});
