import { expect, it, vi } from 'vitest';

import { PendingRequests } from '@/views/pending';

function queue(timeout: string) {
    vi.useFakeTimers();
    const pending = new PendingRequests<string>(timeout);
    return {
        pending,
        [Symbol.dispose]() {
            pending.dispose(new Error('View closed'));
            vi.useRealTimers();
        }
    };
}

async function failTransfer(pending: PendingRequests<string>) {
    const failure = new DOMException('Could not clone', 'DataCloneError');
    let failedId = -1;
    // Act
    const failed = pending.request((id) => {
        failedId = id;
        throw failure;
    });
    await expect(failed).rejects.toBe(failure);

    // Assert
    expect(pending.take(failedId)).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
}

async function expireRequest(pending: PendingRequests<string>) {
    let expiredId = -1;
    // Act
    const expired = pending.request((id) => {
        expiredId = id;
    });
    const rejected = expect(expired).rejects.toThrow('Solution module request timed out');
    await vi.advanceTimersByTimeAsync(129_999);
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);

    // Assert
    await rejected;
    expect(pending.take(expiredId)).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
}

it('releases failed transfers and expired requests without allowing late replies', async () => {
    // Arrange
    using requests = queue('Solution module request timed out');
    await failTransfer(requests.pending);
    await expireRequest(requests.pending);
});

function concurrent(pending: PendingRequests<string>) {
    let firstId = -1;
    let secondId = -1;
    const first = pending.request((id) => {
        firstId = id;
    });
    const second = pending.request((id) => {
        secondId = id;
    });
    return { firstId, secondId, first, second };
}

async function expectSettled(
    pending: PendingRequests<string>,
    closed: Error,
    { firstId, secondId, first, second }: ReturnType<typeof concurrent>
) {
    // Assert
    expect(firstId).not.toBe(secondId);
    await expect(second).resolves.toBe('Second reply');
    await expect(first).rejects.toBe(closed);
    expect(pending.take(firstId)).toBeUndefined();
    expect(pending.take(secondId)).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
}

it('settles concurrent replies independently and disposes unresolved requests and deadlines', async () => {
    // Arrange
    using requests = queue('Solution request timed out');
    const pair = concurrent(requests.pending);
    const closed = new Error('View closed');
    const send = vi.fn<(id: number) => void>();

    // Act
    requests.pending.take(pair.secondId)?.resolve('Second reply');
    requests.pending.dispose(closed);
    await expectSettled(requests.pending, closed, pair);
    await expect(requests.pending.request(send)).rejects.toBe(closed);
    expect(send).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
});
