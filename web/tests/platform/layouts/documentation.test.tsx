import { Route, Routes, useLocation } from 'react-router';
import { expect, it } from 'vitest';

import Layout from '@/platform/layouts/documentation';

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
    ['/docs/sdk/views/layouts/?test=1#card', '/docs/sdk/views/card/?test=1', 'Card'],
    ['/docs/sdk/views/#form', '/docs/sdk/views/forms/', 'Form'],
    ['/docs/sdk/views/forms/#form', '/docs/sdk/views/form/', 'Form'],
    ['/docs/sdk/views/react-hooks/#usestate', '/docs/sdk/views/use-state/', 'useState'],
    ['/docs/sdk/views/hooks/#use-api', '/docs/sdk/views/use-api/', 'useApi']
])('resolves %s to the active documentation page', async (from, to, heading) => {
    await withMounted(
        <Routes>
            <Route element={<Layout />}>
                <Route path="/docs/sdk/views/:component" element={<Destination />} />
                <Route path="/docs/sdk/views" element={<Destination />} />
            </Route>
        </Routes>,
        async (output) => {
            expect(output.querySelector('output')?.textContent).toBe(to);
            expect(output.querySelector('h1')?.textContent).toBe(heading);
            expect(output.querySelector('[aria-label="Views"]')).toBeNull();
            expect(output.querySelector('[aria-label="Solutions"] [aria-current]')?.textContent).toBe('Views');
            expect(output.querySelector('[aria-label="Platform"]')).not.toBeNull();
        },
        { path: from }
    );
});
