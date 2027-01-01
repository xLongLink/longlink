// @vitest-environment happy-dom
import { mockFetch } from '@web/tests/http';
import { membership, user } from '@web/tests/platform/render';
import { waitForRender, withMounted } from '@web/tests/render';
import { act } from 'react';
import { Route, Routes } from 'react-router';
import { expect, it, vi } from 'vitest';

import Authenticated from '@/platform/layouts/authenticated';
import OrganizationAccess from '@/platform/layouts/organization-access';
import PlatformRoot from '@/platform/root';
import Settings from '@/platform/routes/orgs/settings';

const base = `/api/v1/organizations/${membership.organization.id}`;

function loadingRequests() {
    const pending = new Map<string, (response: Response) => void>();
    const transport = mockFetch((_, path) => {
        const { promise, resolve } = Promise.withResolvers<Response>();
        pending.set(path, resolve);
        return promise;
    });

    async function respond(path: string, data: unknown) {
        await act(async () => {
            await vi.waitFor(() => expect(pending.has(path)).toBe(true));
            pending.get(path)?.(Response.json(data));
        });
    }
    return {
        respond,
        [Symbol.dispose]() {
            transport.mockRestore();
            localStorage.removeItem('longlink:appearance');
        }
    };
}

function expectInitialLoading(output: HTMLElement) {
    expect(output.querySelector('[role="status"][aria-label="Loading account"] svg')).not.toBeNull();
    expect(output.querySelector('nav')).toBeNull();
    expect(output.querySelector('[data-slot="avatar"]')).toBeNull();
    expect(output.textContent).not.toContain(user.name);
    expect(output.querySelector('[aria-label="LongLink home"]')).toBeNull();
}

it('keeps settings private until account and organization membership load', async () => {
    // Arrange
    using requests = loadingRequests();
    // Act
    await withMounted(
        <Routes>
            <Route element={<PlatformRoot />}>
                <Route element={<Authenticated />}>
                    <Route element={<OrganizationAccess />}>
                        <Route path="/editor/orgs/:organization/settings" element={<Settings />} />
                    </Route>
                </Route>
            </Route>
        </Routes>,
        async (output) => {
            expectInitialLoading(output);
            await requests.respond('/api/v1/me', user);
            await waitForRender(() =>
                expect(output.querySelector('main [aria-label="Loading organization"]')).not.toBeNull()
            );
            expect(output.textContent).not.toContain(membership.organization.name);
            await requests.respond(base, membership);
            await waitForRender(() => expect(output.textContent).toContain(membership.organization.name));
            expect(output.querySelector('[aria-label="Loading organization"]')).toBeNull();
        },
        { path: `/editor/orgs/${membership.organization.id}/settings` }
    );
});
