import { skipToken, useQuery } from '@tanstack/react-query';
import { renderStatic } from '@web/tests/render';
import type { ReactNode } from 'react';
import { Outlet, Route, Routes } from 'react-router';
import { vi } from 'vitest';

import { ApiBoundary } from '@/components/api';
import { ApiErrorContext } from '@/lib/errors';
import { zCurrentUser, zUserOrganizationMembership } from '@/lib/generated/platform-api-v1/zod.gen';
import { currentUserKey } from '@/lib/react-query';
import { CurrentUserContext } from '@/platform/hooks/use-user';
import type { OrganizationContext } from '@/platform/layouts/organization-access';

export const user = zCurrentUser.parse({
    id: '00000000-0000-4000-8000-000000000001',
    name: 'Owner',
    email: 'owner@example.com',
    avatar: '',
    administrator: false,
    theme: 'system'
});

export const membership = zUserOrganizationMembership.parse({
    organization: { id: '00000000-0000-4000-8000-000000000002', name: 'Acme', status: 'running' },
    role: 'owner'
});

/** Supplies an account observer without requesting an unrelated identity refresh. */
export function TestAccountProvider({
    children,
    account = user
}: {
    children: ReactNode;
    account?: typeof user | null;
}) {
    const currentUser = useQuery({ queryKey: currentUserKey, initialData: account, queryFn: skipToken });

    return <CurrentUserContext value={currentUser}>{children}</CurrentUserContext>;
}

interface PlatformOptions {
    path?: string;
    resources?: readonly (readonly [string, object])[];
    pattern?: string;
    context?: typeof membership | OrganizationContext;
}

/** Renders a resolved Platform route with validated identity and explicit cached API responses. */
export function renderPlatform(
    children: ReactNode,
    { path = '/', resources = [], pattern = '*', context = membership }: PlatformOptions = {}
) {
    return renderStatic(
        <ApiErrorContext value={vi.fn<() => void>()}>
            <TestAccountProvider>
                <Routes>
                    <Route element={<Outlet context={context} />}>
                        <Route path={pattern} element={<ApiBoundary>{children}</ApiBoundary>} />
                    </Route>
                </Routes>
            </TestAccountProvider>
        </ApiErrorContext>,
        path,
        resources
    );
}
