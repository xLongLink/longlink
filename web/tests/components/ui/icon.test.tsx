// @vitest-environment happy-dom
import { act } from 'react';
import { withMounted } from '../../render';
import * as icons from '@xlonglink/core/views/lib/icons';
import { Icon } from '@xlonglink/core/views/display/icon';
import { it, expect, vi, afterEach } from 'vite-plus/test';

afterEach(() => {
    vi.restoreAllMocks();
});

it('keeps a decorative warning glyph after deferred loading fails', async () => {
    // A network failure must leave a stable fallback, not an unlabeled image or a broken action.
    vi.spyOn(icons, 'load').mockRejectedValue(new Error('Icon unavailable'));
    vi.useFakeTimers();

    try {
        await withMounted(<Icon icon="search" size="md" />, async (output) => {
            await act(async () => {
                await vi.runAllTimersAsync();
            });

            expect(output.querySelector('svg')?.classList.contains('lucide-triangle-exclamation-point')).toBe(true);
            expect(output.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
        });
    } finally {
        vi.useRealTimers();
    }
});
