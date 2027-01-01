// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import { QueryClient } from '@tanstack/react-query';
import { TestAccountProvider, user } from '@web/tests/platform/render';
import { withMounted } from '@web/tests/render';
import { act, useEffect } from 'react';
import { Route, Routes } from 'react-router';
import { expect, it, vi } from 'vitest';

import { ApiBoundary } from '@/components/api';
import { ApiErrorContext } from '@/lib/errors';
import AdminAccess from '@/platform/layouts/admin-access';
import Editor from '@/platform/layouts/editor';

function ProtectedAdmin({ onMount }: { onMount: () => void }) {
    useEffect(onMount, [onMount]);

    return <p>Protected administration</p>;
}

function expectHiddenAdmin(output: HTMLElement) {
    expect(output.textContent).not.toContain('Protected administration');
    expect(output.querySelector('button[aria-label="Administration"]')).toBeNull();
    expect(output.querySelector('a[href*="/admin/compute"]')).toBeNull();
}

it.each([false, true])(
    'admits nested administration only for administrators (administrator: %s)',
    async (administrator) => {
        // Arrange
        const mounted = vi.fn<() => void>();
        const client = new QueryClient();
        client.setQueryData(['api', '/api/v1/me/organizations'], []);

        // Act
        await withMounted(
            <TestAccountProvider account={{ ...user, administrator }}>
                <ApiErrorContext value={vi.fn()}>
                    <ApiBoundary>
                        <Routes>
                            <Route element={<Editor />}>
                                <Route element={<AdminAccess />}>
                                    <Route path="/editor/admin/users" element={<ProtectedAdmin onMount={mounted} />} />
                                    <Route path="/editor/admin/compute" element={<h1>Compute</h1>} />
                                </Route>
                            </Route>
                        </Routes>
                    </ApiBoundary>
                </ApiErrorContext>
            </TestAccountProvider>,
            async (output) => {
                // Assert
                if (!administrator) {
                    expect(output.querySelector('h1')?.textContent).toBe("We can't find that page");
                    expect(mounted).not.toHaveBeenCalled();
                    expectHiddenAdmin(output);

                    return;
                }

                expect(mounted).toHaveBeenCalledOnce();
                expect(output.textContent).toContain('Protected administration');
                const options = output.querySelector('#editor-options')!;
                expect(options.querySelector('a[aria-current="page"]')?.textContent).toBe('Users');
                const shield = output.querySelector<HTMLButtonElement>('button[aria-label="Administration"]')!;
                await act(async () => shield.click());
                expect(options.querySelector('a[href*="/admin/compute"]')).toBeNull();
                await act(async () => shield.click());
                await act(async () => options.querySelector<HTMLAnchorElement>('a[href*="/admin/compute"]')!.click());
                expect(output.querySelector('main h1')?.textContent).toBe('Compute');
                expect(options.querySelector('a[aria-current="page"]')?.textContent).toBe('Compute');
            },
            { path: '/editor/admin/users', client }
        );
    }
);
