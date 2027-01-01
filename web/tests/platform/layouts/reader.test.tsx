// @vitest-environment happy-dom
import userEvent from '@testing-library/user-event';
import { hasViewport, withMounted } from '@web/tests/render';
import { act } from 'react';
import { Route, Routes } from 'react-router';
import { afterEach, expect, it } from 'vitest';

import Legal from '@/platform/layouts/legal';
import { HydrateFallback } from '@/platform/root';
import Privacy from '@/platform/routes/legal/privacy';
import Terms from '@/platform/routes/legal/terms';

if (!hasViewport(window)) throw new Error('Expected happy-dom');
const viewport = window.happyDOM;

const initialViewport = { width: window.innerWidth, height: window.innerHeight };

afterEach(() => viewport.setViewport(initialViewport));

async function openNavigation(output: HTMLElement) {
    expect(output.querySelector('[aria-label="On this page"]')).toBeNull();
    expect(output.querySelector('h2#your-rights')).not.toBeNull();
    const trigger = output.querySelector<HTMLButtonElement>('button[aria-label="Documentation navigation"]');

    if (!trigger) throw new Error('Missing navigation trigger');

    await act(async () => trigger.click());
    return trigger;
}

function termsLink(output: HTMLElement) {
    const navigation = output.querySelector('nav[aria-label="Documentation"]');
    const privacy = navigation?.querySelector('a[href="/privacy"]');
    const link = navigation?.querySelector<HTMLAnchorElement>('a[href="/terms"]');

    if (!privacy || !link) throw new Error('Missing legal navigation');
    expect(privacy.getAttribute('aria-current')).toBe('page');
    return { link, privacy };
}

it.each(['/terms', '/docs/sdk'])('keeps the active sidebar link available while %s loads', async (path) => {
    await withMounted(
        <HydrateFallback />,
        async (output) => {
            const menu = output.querySelector<HTMLButtonElement>('button[aria-label="Documentation navigation"]');
            await act(async () => menu?.click());
            expect(menu?.getAttribute('aria-expanded')).toBe('true');
            const current = output.querySelector('main nav a[aria-current="page"]');
            expect(current?.getAttribute('href')).toBe(path);
            expect(output.querySelector('article [role="status"]')).not.toBeNull();
        },
        { path: `${path}/` }
    );
});

it('navigates legal pages from the docs menu without a table of contents', async () => {
    viewport.setViewport({ width: 390 });

    await withMounted(
        <Routes>
            <Route element={<Legal />}>
                <Route path="/privacy/" element={<Privacy />} />
                <Route path="/terms/" element={<Terms />} />
            </Route>
        </Routes>,
        async (output) => {
            const user = userEvent.setup();

            const trigger = await openNavigation(output);

            const { link, privacy } = termsLink(output);

            expect(trigger.getAttribute('aria-expanded')).toBe('true');

            await act(async () => {
                link.focus();
                await user.keyboard('{Enter}');
            });
            expect(output.querySelector('h1')?.textContent).toContain('Terms');
            expect(output.querySelector('h2#your-rights')).toBeNull();
            expect(trigger.getAttribute('aria-expanded')).toBe('false');

            expect(link.getAttribute('aria-current')).toBe('page');
            expect(privacy.hasAttribute('aria-current')).toBe(false);
        },
        { path: '/privacy/' }
    );
});
