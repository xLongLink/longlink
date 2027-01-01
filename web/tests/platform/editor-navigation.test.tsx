// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import { QueryClient } from '@tanstack/react-query';
import { mockFetch } from '@web/tests/http';
import { TestAccountProvider, user } from '@web/tests/platform/render';
import { waitForRender, withMounted } from '@web/tests/render';
import { act } from 'react';
import { useLocation } from 'react-router';
import { expect, it } from 'vitest';

import Editor from '@/platform/layouts/editor';

function Location() {
    return <output>{useLocation().pathname}</output>;
}

async function withEditor(administrator: boolean, check: (output: HTMLElement) => Promise<void>) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    client.setQueryData(['api', '/api/v1/me/organizations'], []);
    await withMounted(
        <TestAccountProvider account={{ ...user, administrator }}>
            <Location />
            <Editor />
        </TestAccountProvider>,
        check,
        { client, path: '/editor/' }
    );
}

it.each([false, true])(
    'limits administration links and preserves modified link gestures (admin: %s)',
    async (administrator) => {
        await withEditor(administrator, async (output) => {
            const sidebar = output.querySelector('x-editor-sidebar')!;
            const group = administrator ? 'Administration' : 'Personal settings';
            const target = administrator ? '/editor/admin/users' : '/editor/user/settings';
            expect(Boolean(sidebar.querySelector('button[aria-label="Administration"]'))).toBe(administrator);
            const docs = sidebar.querySelector<HTMLAnchorElement>('a[href="/docs/"]')!;
            expect(docs.target).toBe('_blank');
            expect(docs.relList.contains('noopener')).toBe(true);

            await act(async () => sidebar.querySelector<HTMLButtonElement>(`button[aria-label="${group}"]`)!.click());
            const link = sidebar.querySelector<HTMLAnchorElement>(`#editor-options a[href^="${target}"]`)!;
            const modified = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true });
            await act(async () => {
                link.dispatchEvent(modified);
            });

            expect(modified.defaultPrevented).toBe(false);
            expect(output.querySelector('output')?.textContent).toBe('/editor/');
            await act(async () => link.click());
            expect(output.querySelector('output')?.textContent).toBe(target);
        });
    }
);

it('retains the session on denied logout and retries without duplicate writes', async () => {
    const previous = localStorage.getItem('longlink:appearance');
    localStorage.setItem('longlink:appearance', 'dark');
    const calls: string[] = [];
    const transport = mockFetch((request, path) => {
        if (path === '/api/v1/me/organizations' && request.method === 'GET') return Response.json([]);
        calls.push(`${request.method} ${path} ${request.credentials}`);
        return calls.length === 1
            ? Response.json({ detail: 'Denied' }, { status: 403 })
            : new Response(null, { status: 204 });
    });
    try {
        await withEditor(false, async (output) => {
            const button = [...output.querySelectorAll('button')].find(
                (item) => item.textContent?.trim() === 'Sign out'
            )!;
            await act(async () => {
                button.click();
                button.click();
            });
            await waitForRender(() =>
                expect(output.querySelector('[role=alert]')?.textContent).toContain('Sign out failed')
            );
            expect(localStorage.getItem('longlink:appearance')).toBe('dark');
            expect(calls).toHaveLength(1);

            await act(async () => {
                button.click();
                button.click();
            });
            await waitForRender(() => expect(output.querySelector('a[href="/login"]')).not.toBeNull());
            expect(localStorage.getItem('longlink:appearance')).toBeNull();
            expect(calls).toEqual(['POST /api/v1/auth/logout include', 'POST /api/v1/auth/logout include']);
        });
    } finally {
        transport.mockRestore();
        if (previous === null) localStorage.removeItem('longlink:appearance');
        else localStorage.setItem('longlink:appearance', previous);
    }
});
