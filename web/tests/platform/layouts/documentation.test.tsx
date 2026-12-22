import { Route, Routes, useLocation } from 'react-router';
import { expect, it } from 'vitest';

import Layout from '@/platform/layouts/documentation';
import Redirect from '@/platform/routes/docs/redirect';

// @vitest-environment happy-dom
import { withMounted } from '../../render';

function Destination() {
    const { pathname, search, hash } = useLocation();
    return (
        <output>
            {pathname}
            {search}
            {hash}
        </output>
    );
}

it.each([
    ['/docs/sdk/views/card/?test=1', '/docs/sdk/views/layouts/?test=1#card', 'Layout'],
    ['/docs/sdk/views/#form', '/docs/sdk/views/forms/', 'Form'],
    ['/docs/sdk/views/form/', '/docs/sdk/views/forms/#form', 'Form'],
    ['/docs/sdk/views/react-hooks/#usestate', '/docs/sdk/views/hooks/#usestate', 'Hooks']
])('resolves %s to the active category and preserves its destination', async (from, to, category) => {
    await withMounted(
        <Routes>
            <Route element={<Layout />}>
                <Route path="/docs/sdk/views/:component" element={<Redirect />} />
                <Route path="/docs/sdk/views" element={<Destination />} />
                <Route path="/docs/sdk/views/layouts" element={<Destination />} />
                <Route path="/docs/sdk/views/forms" element={<Destination />} />
                <Route path="/docs/sdk/views/hooks" element={<Destination />} />
            </Route>
        </Routes>,
        async (output) => {
            expect(output.querySelector('output')?.textContent).toBe(to);
            expect(output.querySelector('h1')?.textContent).toBe(category);
            expect(output.querySelector('[aria-label="Views"]')).toBeNull();
            expect(output.querySelector('[aria-label="Solutions"] [aria-current]')?.textContent).toBe('Views');
            expect(output.querySelector('[aria-label="Platform"]')).not.toBeNull();
        },
        { path: from }
    );
});
