import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router';

import { zOrganizationSolutionSummary } from '@/lib/generated/platform-api-v1/zod.gen';
import { useApiInvalidation } from '@/lib/hooks/use-api-invalidation';
import { useNotification } from '@/lib/notifications';
import { apiQueryOptions } from '@/lib/react-query';
import { useCurrentUser } from '@/platform/hooks/use-user';
import { canMaintain } from '@/platform/permissions';
import CreateSolution from '@/platform/routes/orgs/dialogs/create-solution';

import { useWorkspaceAccount } from './account';
import type { Membership } from './solutions';
import './workspaces';
import type { WorkspaceHost } from './workspaces';

declare module 'react' {
    namespace JSX {
        interface IntrinsicElements {
            'x-workspaces': { host: WorkspaceHost };
        }
    }
}

interface ConnectionProps {
    home: boolean;
    membership?: Membership;
    organizations: string[];
}

interface Creation {
    workspace: string;
    created: (id: string) => void;
    user: string;
    organization: string;
}

function CreationDialog({ creation, close }: { creation: Creation; close: () => void }) {
    const notify = useNotification();
    const invalidate = useApiInvalidation(`/api/v1/organizations/${creation.organization}/solutions`);
    async function saved(id?: string) {
        await invalidate();
        if (id) {
            try {
                creation.created(id);
                notify(`Solution created. Find it under ${creation.workspace} in Connected editors.`);
                return;
            } catch {
                // Creation succeeded even if the browser denied local storage.
            }
        }
        notify('Solution created, but the workspace shortcut could not be saved.');
    }
    return (
        <CreateSolution
            workspace={creation.workspace}
            organizationId={creation.organization}
            onSaved={saved}
            onClose={close}
        />
    );
}

export default function Connections({ home, membership, organizations }: ConnectionProps) {
    const { data: user } = useCurrentUser();
    const account = useWorkspaceAccount();
    const { hash, search, state } = useLocation();
    const navigate = useNavigate();
    const client = useQueryClient();
    const organization = membership?.organization.id;
    const path = `/api/v1/organizations/${organization}/solutions`;
    const [creation, setCreation] = useState<Creation>();
    const host: WorkspaceHost = {
        home,
        membership,
        organizations,
        account,
        navigate,
        user: user?.id ?? '',
        connecting: hash === '#connect',
        address: typeof state === 'string' ? state : undefined,
        dismiss: () => void navigate({ search, hash: '' }, { replace: true }),
        showForm: (origin) => void navigate({ search, hash: '#connect' }, { state: origin }),
        create(workspace, created) {
            if (organization && user && membership && canMaintain(membership.role))
                setCreation({ workspace, created, user: user.id, organization });
        },
        async solutions() {
            return await client.fetchQuery(apiQueryOptions(path, zOrganizationSolutionSummary.array()));
        }
    };
    return (
        <>
            <x-workspaces host={host} />
            {home &&
                creation &&
                user?.id === creation.user &&
                membership &&
                organization === creation.organization &&
                canMaintain(membership.role) && (
                    <CreationDialog creation={creation} close={() => setCreation(undefined)} />
                )}
        </>
    );
}
