import { it, expect, vi } from 'vitest';
import { PendingRequests } from '@/views/pending';

it('releases failed transfers and expired requests without allowing late replies', async () => {
    // Arrange
    vi.useFakeTimers();
    const pending = new PendingRequests<string>('Solution module request timed out');
    const failure = new DOMException('Could not clone', 'DataCloneError');
    let failedId = -1;
    let expiredId = -1;

    try {
        // Act
        const failed = pending.request((id) => {
            failedId = id;
            throw failure;
        });
        await expect(failed).rejects.toBe(failure);

        // Assert
        expect(pending.take(failedId)).toBeUndefined();
        expect(vi.getTimerCount()).toBe(0);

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
    } finally {
        pending.dispose(new Error('View closed'));
        vi.useRealTimers();
    }
});

it('settles concurrent replies independently and disposes unresolved requests and deadlines', async () => {
    // Arrange
    vi.useFakeTimers();
    const pending = new PendingRequests<string>('Solution request timed out');
    let firstId = -1;
    let secondId = -1;
    const first = pending.request((id) => {
        firstId = id;
    });
    const second = pending.request((id) => {
        secondId = id;
    });
    const closed = new Error('View closed');
    const send = vi.fn<(id: number) => void>();

    try {
        // Act
        pending.take(secondId)?.resolve('Second reply');
        pending.dispose(closed);

        // Assert
        expect(firstId).not.toBe(secondId);
        await expect(second).resolves.toBe('Second reply');
        await expect(first).rejects.toBe(closed);
        expect(pending.take(firstId)).toBeUndefined();
        expect(pending.take(secondId)).toBeUndefined();
        expect(vi.getTimerCount()).toBe(0);
        await expect(pending.request(send)).rejects.toBe(closed);
        expect(send).not.toHaveBeenCalled();
        expect(vi.getTimerCount()).toBe(0);
    } finally {
        pending.dispose(closed);
        vi.useRealTimers();
    }
});
