import { QueryClient } from '@tanstack/react-query';
import { Route, Routes, useLocation } from 'react-router';
import { expect } from 'vitest';
import type { z } from 'zod';

import { ApiBoundary } from '@/components/api';
import { ApiErrorContext } from '@/lib/errors';
import * as schemas from '@/lib/generated/platform-api-v1/zod.gen';
import { useApi } from '@/lib/hooks/use-api';
import Editor from '@/platform/layouts/editor';
import OrganizationAccess from '@/platform/layouts/organization-access';
import Settings from '@/platform/routes/orgs/settings';

import { withMounted } from '../../../render';
import { membership, TestAccountProvider, user } from '../../render';

export type OrganizationMemberAccessResponse = z.output<typeof schemas.zOrganizationMemberAccessResponse>;

export type UserOrganizationMembership = z.output<typeof schemas.zUserOrganizationMembership>;

export const base = `/api/v1/organizations/${membership.organization.id}`;

export const members = schemas.zOrganizationMemberAccessResponse.array().parse([
    { user, role: 'owner' },
    {
        user: { id: '00000000-0000-4000-8000-000000000003', name: 'Mina', email: 'mina@example.com', avatar: '' },
        role: 'read'
    },
    {
        user: { id: '00000000-0000-4000-8000-000000000004', name: 'Noah', email: 'noah@example.com', avatar: '' },
        role: 'write'
    }
]);

/** Observes the account's independently cached organization list alongside its settings. */
function AccountRole() {
    const [organizations] = useApi('/api/v1/me/organizations', schemas.zUserOrganizationMembership.array());

    return <output aria-label="Account organization role">{organizations[0]?.role}</output>;
}

function CurrentRoute() {
    const { pathname, search, hash } = useLocation();
    return <output aria-label="Current route">{pathname + search + hash}</output>;
}

interface SettingsOptions {
    access: UserOrganizationMembership;
    memberRows: OrganizationMemberAccessResponse[];
    fragment?: string;
    search?: string;
    expectedErrors?: unknown[];
}

/** Mounts the real membership boundary so refreshed permissions reach the settings controls. */
export async function withOrganizationSettings(
    { access, memberRows, fragment = 'members', search = '', expectedErrors = [] }: SettingsOptions,
    check: (output: HTMLElement, client: QueryClient) => Promise<void>
) {
    const errors: unknown[] = [];

    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0, refetchOnMount: false } } });

    client.setQueryData(['api', base], access);
    client.setQueryData(['api', `${base}/tags`], []);
    client.setQueryData(['api', `${base}/members`], memberRows);
    client.setQueryData(['api', `${base}/invitations`], []);
    client.setQueryData(['api', '/api/v1/me/organizations'], [access]);

    await withMounted(
        <ApiErrorContext
            value={(error) => {
                errors.push(error);
            }}
        >
            <TestAccountProvider>
                <CurrentRoute />
                <ApiBoundary>
                    <AccountRole />
                </ApiBoundary>
                <ApiBoundary>
                    <Routes>
                        <Route path="/editor/" element={<h1>Connected editors</h1>} />
                        <Route path="/editor/user/organizations" element={<h1>Organizations overview</h1>} />
                        <Route element={<Editor />}>
                            <Route element={<OrganizationAccess />}>
                                <Route path="/editor/orgs/:organization/settings" element={<Settings />} />
                            </Route>
                        </Route>
                    </Routes>
                </ApiBoundary>
            </TestAccountProvider>
        </ApiErrorContext>,
        async (output) => check(output, client),
        { path: `/editor/orgs/${access.organization.id}/settings${search}#${fragment}`, client }
    );
    expect(errors).toEqual(expectedErrors);
}
