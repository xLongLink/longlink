import { expect, test } from 'bun:test';

import { suggestDetailsLayout } from '@/ui/base/suggestDetailsLayout.js';

const viewport = { width: 900, height: 600 };
const info = { lineHeight: 20, borderWidth: 1, borderHeight: 2, horizontalPadding: 14, verticalPadding: 22 };
const size = { width: 370, height: 150 };

test('editor details flip left and grow up at the lower right edge', async () => {
    const anchor = { left: 600, top: 480, width: 260, height: 100 };

    const layout = await suggestDetailsLayout(anchor, size, viewport, info, ['right', 'left', 'bottom'], true);

    expect(layout.left + layout.width).toBe(anchor.left - 1);
    expect(layout.top + layout.height).toBe(578);
    expect(layout.alignTop).toBe(false);
    expect(layout.right).toBe(false);
});

test('terminal details stay above the row when there is only room above or on the excluded left', async () => {
    const anchor = { left: 600, top: 480, width: 260, height: 100 };

    const layout = await suggestDetailsLayout(anchor, size, viewport, info, ['right', 'bottom', 'top'], true);

    expect(layout.left).toBe(anchor.left);
    expect(layout.width).toBe(258);
    expect(layout.top + layout.height).toBe(anchor.top + 1);
});

test('resizing oversized details keeps the panel inside the viewport and preserves the border overlap', async () => {
    const anchor = { left: 20, top: 40, width: 220, height: 80 };
    const oversized = { width: 1000, height: 900 };

    const layout = await suggestDetailsLayout(anchor, oversized, viewport, info, ['right', 'left', 'bottom'], true);

    expect(layout.left).toBe(239);
    expect(layout.left + layout.width).toBeLessThanOrEqual(viewport.width - info.horizontalPadding);
    expect(layout.top + layout.height).toBeLessThanOrEqual(viewport.height - info.verticalPadding);
});
