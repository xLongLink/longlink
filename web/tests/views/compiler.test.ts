import { expect, it, vi } from 'vitest';

import { compileView } from '@/views/compiler';

it('releases the module without evaluating a View closed during import', async () => {
    // Arrange
    const controller = new AbortController();
    const evaluate = vi.fn();
    const load = vi.fn(async (_url: string) => {
        controller.abort();
        return { default: evaluate };
    });
    const revoke = vi.spyOn(URL, 'revokeObjectURL');
    try {
        // Act
        const view = compileView('export default function View() { return null; }', {
            load,
            signal: controller.signal
        });

        // Assert
        await expect(view).rejects.toBe(controller.signal.reason);
        expect(evaluate).not.toHaveBeenCalled();
        expect(revoke).toHaveBeenCalledExactlyOnceWith(load.mock.calls[0][0]);
    } finally {
        revoke.mockRestore();
    }
});
