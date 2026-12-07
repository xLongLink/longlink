// @vitest-environment happy-dom
import { withMounted } from '../../render';
import { it, expect, vi } from 'vite-plus/test';
import { act, useLayoutEffect, useState } from 'react';
import { useObjectUrl } from '@/components/longlink/hooks/use-object-url';

it('does not expose a revoked URL when the same Blob returns after removal', async () => {
    // Arrange
    const body = new Blob(['image'], { type: 'image/png' });
    const sources: string[] = [];
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValueOnce('blob:first').mockReturnValueOnce('blob:next');
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    function Preview() {
        const [visible, setVisible] = useState(true);
        const src = useObjectUrl(visible ? body : undefined);
        useLayoutEffect(() => {
            if (src) sources.push(src);
        }, [src]);
        return (
            <>
                <button type="button" onClick={() => setVisible(!visible)}>
                    Toggle
                </button>
                <img src={src} alt="Preview" />
            </>
        );
    }

    try {
        await withMounted(<Preview />, async (output) => {
            const toggle = output.querySelector('button');
            if (!toggle) throw new Error('Expected preview controls');

            // Act
            await act(async () => toggle.click());

            // Assert
            expect(output.querySelector('img')?.getAttribute('src')).toBeNull();
            expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:first');

            // Act
            await act(async () => toggle.click());

            // Assert
            expect(output.querySelector('img')?.getAttribute('src')).toBe('blob:next');
            expect(sources).toEqual(['blob:first', 'blob:next']);
        });
        expect(revoke.mock.calls).toEqual([['blob:first'], ['blob:next']]);
    } finally {
        create.mockRestore();
        revoke.mockRestore();
    }
});
