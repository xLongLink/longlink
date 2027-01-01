import { useQuery } from '@tanstack/react-query';
import { Outlet, useLocation, useMatch, useNavigate, useParams } from 'react-router';

import { zUserOrganizationMembership } from '@/lib/generated/platform-api-v1/zod.gen';
import { useApiInvalidation } from '@/lib/hooks/use-api-invalidation';
import { useDialog } from '@/lib/hooks/use-selection';
import { apiQueryOptions } from '@/lib/react-query';
import { useCurrentUser } from '@/platform/hooks/use-user';
import CreateOrganization from '@/platform/routes/user/dialogs/create-organization';
import { useWorkspaceAccount } from '@/platform/workspaces/account';
import Connections from '@/platform/workspaces/connections';

import { navigation } from './navigation';
import './sidebar';
import type { SidebarModel } from './sidebar';

declare module 'react' {
    namespace JSX {
        interface IntrinsicElements {
            'x-editor-sidebar': { model: SidebarModel };
        }
    }
}

export default function Editor() {
    const { data: user } = useCurrentUser();
    const account = useWorkspaceAccount();
    const creation = useDialog();
    const refresh = useApiInvalidation('/api/v1/me/organizations');
    const {
        data: memberships,
        error,
        refetch
    } = useQuery({
        ...apiQueryOptions('/api/v1/me/organizations', zUserOrganizationMembership.array()),
        staleTime: 1000,
        enabled: !!user
    });
    const { organization } = useParams();
    const location = useLocation();
    const navigate = useNavigate();
    const home = !!useMatch('/editor');
    const requested = organization ?? new URLSearchParams(location.search).get('organization');
    const selected =
        user &&
        (requested === null ? memberships?.[0] : memberships?.find((item) => item.organization.id === requested));
    const id = selected?.organization.id ?? '';
    const organizations = user ? (memberships ?? []).map((item) => item.organization) : [];
    const groups = navigation(id, user, location);
    const model: SidebarModel = {
        id,
        organizations,
        groups,
        user,
        navigate,
        route: location.key,
        create: creation.open,
        signOut: async () => {
            await account.signOut();
            await navigate('/editor/', { replace: true });
        }
    };
    return (
        <div className="editor-shell">
            <x-editor-sidebar model={model} />
            <div className="editor-content">
                {error && user && <button onClick={() => void refetch()}>Unable to load organizations. Retry</button>}
                <Connections
                    home={home}
                    account={account}
                    groups={groups}
                    membership={selected ?? undefined}
                    organizations={organizations}
                />
                {!home && <Outlet />}
                {user && creation.isOpen && <CreateOrganization onSaved={refresh} onClose={creation.close} />}
            </div>
        </div>
    );
}
