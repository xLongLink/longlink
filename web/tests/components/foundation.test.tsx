// @vitest-environment happy-dom
import { withMounted } from '@web/tests/render';
import { expect, it } from 'vitest';

import Home from '@/platform/routes/index';

it('exposes the homepage examples as distinct named lists', async () => {
    await withMounted(<Home />, async (output) => {
        for (const name of ['Industries', 'Use cases']) {
            const lists = output.querySelectorAll(`ul[aria-label="${name}"]`);
            expect(lists).toHaveLength(1);
            expect(lists[0].querySelectorAll('li').length).toBeGreaterThan(0);
        }
    });
});
