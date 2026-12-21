import { vi } from 'vitest';

export function logoUrls(first: string, replacement?: string) {
    const complete = vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(false);
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue(first);
    if (replacement !== undefined) create.mockReturnValueOnce(first).mockReturnValueOnce(replacement);
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockReturnValue();
    return {
        create,
        revoke,
        [Symbol.dispose]() {
            complete.mockRestore();
            create.mockRestore();
            revoke.mockRestore();
        }
    };
}
