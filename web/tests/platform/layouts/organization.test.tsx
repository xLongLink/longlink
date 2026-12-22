// @vitest-environment happy-dom
import { QueryClient } from '@tanstack/react-query';
import { act } from 'react';
import { Outlet, Route, Routes } from 'react-router';
import { expect, it, vi } from 'vitest';

import { ApiBoundary } from '@/components/api';
import { ApiErrorContext } from '@/lib/errors';
import { zOrganizationTagResponse } from '@/lib/generated/platform-api-v1/zod.gen';
import Organization from '@/platform/routes/orgs/organization';

import { withMounted } from '../../render';
import { membership, TestAccountProvider } from '../render';

function categoryNavigation() {
    const base = `/orgs/${membership.organization.id}`;

    const tags = zOrganizationTagResponse.array().parse([
        { id: '00000000-0000-4000-8000-000000000003', name: 'Company', kind: 'all', icon: 'app-window' },
        { id: '00000000-0000-4000-8000-000000000004', name: 'Finance', kind: 'tag', icon: 'app-window' }
    ]);

    const categoryHref = `${base}?tag=${tags[1].id}`;

    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0, refetchOnMount: false } } });

    client.setQueryData(['api', `/api/v1/organizations/${membership.organization.id}/tags`], tags);
    client.setQueryData(['api', `/api/v1/organizations/${membership.organization.id}/solutions`], []);
    return { base, tags, categoryHref, client };
}

it('selects the query category and updates it when following organization links', async () => {
    // Arrange
    const { base, tags, categoryHref, client } = categoryNavigation();

    // Act
    await withMounted(
        <ApiErrorContext value={vi.fn<() => void>()}>
            <TestAccountProvider>
                <Routes>
                    <Route element={<Outlet context={membership} />}>
                        <Route
                            path="/orgs/:organization"
                            element={
                                <ApiBoundary>
                                    <Organization />
                                </ApiBoundary>
                            }
                        />
                    </Route>
                </Routes>
            </TestAccountProvider>
        </ApiErrorContext>,
        async (output) => {
            const currentLinks = () =>
                Array.from(
                    output.querySelectorAll('nav[aria-label="Section navigation"] a[aria-current="page"]'),
                    (link) => link.getAttribute('href')
                );
            expect(currentLinks()).toEqual([categoryHref]);

            // Act
            await act(async () =>
                output
                    .querySelector<HTMLAnchorElement>(`nav[aria-label="Section navigation"] a[href="${base}"]`)
                    ?.click()
            );

            // Assert
            expect(currentLinks()).toEqual([base]);

            // Act
            await act(async () => output.querySelector<HTMLAnchorElement>(`a[href="${categoryHref}"]`)?.click());

            // Assert
            expect(currentLinks()).toEqual([categoryHref]);
        },
        { path: `${base}?view=grid&tag=${tags[1].id}`, client }
    );
});
