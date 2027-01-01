import { useQuery } from '@tanstack/react-query';
import { Outlet, useLocation, useMatch, useNavigate, useParams } from 'react-router';

import { zUserOrganizationMembership } from '@/lib/generated/platform-api-v1/zod.gen';
import { useApiInvalidation } from '@/lib/hooks/use-api-invalidation';
import { useDialog } from '@/lib/hooks/use-selection';
import { apiQueryOptions } from '@/lib/react-query';
import { useCurrentUser } from '@/platform/hooks/use-user';
import CreateOrganization from '@/platform/routes/user/dialogs/create-organization';
import { useWorkspaceAccount } from '@/platform/workspaces/account';
import '@/platform/workspaces/workspaces';
import { navigation } from '@/platform/layouts/navigation';
import type { WorkspaceHost } from '@/platform/workspaces/workspaces';
import '@/platform/layouts/sidebar';
import type { SidebarModel } from '@/platform/layouts/sidebar';

declare module 'react' {
    namespace JSX {
        interface IntrinsicElements {
            'x-editor-sidebar': { model: SidebarModel };
            'x-workspaces': { host: WorkspaceHost };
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
    const organizations = user ? (memberships ?? []).map((item) => item.organization) : [];
    const id = (requested === null ? organizations[0] : organizations.find((org) => org.id === requested))?.id ?? '';
    const groups = navigation(id, user, location);
    const host: WorkspaceHost = {
        home,
        account,
        groups,
        organizations,
        organization: id,
        user: user?.id ?? '',
        navigate,
        connecting: location.hash === '#connect',
        address: typeof location.state === 'string' ? location.state : undefined,
        dismiss: () => void navigate({ search: location.search, hash: '' }, { replace: true }),
        showForm: (origin) => void navigate({ search: location.search, hash: '#connect' }, { state: origin })
    };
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
                <x-workspaces host={host} />
                {!home && <Outlet />}
                {user && creation.isOpen && <CreateOrganization onSaved={refresh} onClose={creation.close} />}
            </div>
        </div>
    );
}
