import { useQueryClient } from '@tanstack/react-query';
import { useConfirm } from '@xlonglink/core/hooks';
import { useState } from 'react';
import { useNavigate } from 'react-router';

import { api } from '@/lib/api';
import { useApiError } from '@/lib/errors';
import { isPublicSolutionQuery } from '@/lib/react-query';
import { type Solution, useOrganizationSolutions } from '@/platform/hooks/use-organization-solutions';
import type { OrganizationContext } from '@/platform/layouts/organization-access';
import { canAdminister, canMaintain } from '@/platform/permissions';

import CreateSolution from './dialogs/create-solution';
import DeploymentReview from './dialogs/deployment-review';
import { SolutionLogsDialog } from './dialogs/solution-logs';
import { SolutionPermissionsDialog } from './dialogs/solution-permissions';
import { SolutionTags } from './dialogs/solution-tags';
import './solution-list';
import type { ListModel, SolutionAction } from './solution-list';

declare module 'react' {
    namespace JSX {
        interface IntrinsicElements {
            'x-solution-list': { model: ListModel };
        }
    }
}

export default function SolutionSettings({
    membership,
    browse = false
}: {
    membership: OrganizationContext;
    browse?: boolean;
}) {
    const { organization, role, tags } = membership;
    const [solutions, invalidate] = useOrganizationSolutions(organization.id);
    const navigate = useNavigate();
    const client = useQueryClient();
    const report = useApiError();
    const confirm = useConfirm();
    const [dialog, setDialog] = useState<{ kind: SolutionAction | 'Create'; id?: string }>();
    const close = () => setDialog(undefined);
    const row = solutions.find((item) => item.id === dialog?.id);

    function action(kind: SolutionAction, item: Solution) {
        if (kind !== 'Delete') return setDialog({ kind, id: item.id });
        confirm({
            title: 'Delete solution',
            description: `Delete solution ${item.name}?`,
            actionLabel: 'Delete',
            actionVariant: 'destructive',
            onAction: async () => {
                await api.delete(`/api/v1/solutions/${item.id}`);
                await invalidate();
            }
        });
    }
    async function changeVisibility(item: Solution) {
        await api.patch(`/api/v1/solutions/${item.id}/visibility`, { json: { public: !item.public } });
        await Promise.all([
            invalidate(),
            client.invalidateQueries({ predicate: (query) => isPublicSolutionQuery(query, item.id) })
        ]);
    }
    const model: ListModel = {
        browse,
        membership,
        solutions,
        navigate,
        action,
        create: () => setDialog({ kind: 'Create' }),
        async visibility(item) {
            if (!item.public) {
                confirm({
                    title: 'Make solution public',
                    description: `Anyone can discover ${item.name} and read its live data without signing in.`,
                    actionLabel: 'Make public',
                    onAction: async () => await changeVisibility(item)
                });
                return;
            }
            try {
                await changeVisibility(item);
            } catch (error) {
                report(error);
            }
        }
    };
    return (
        <>
            <x-solution-list model={model} />
            {canMaintain(role) && (
                <>
                    {dialog?.kind === 'Create' && (
                        <CreateSolution organizationId={organization.id} onSaved={invalidate} onClose={close} />
                    )}
                    {row && dialog?.kind === 'Permissions' && canAdminister(role) && (
                        <SolutionPermissionsDialog
                            solutionId={row.id}
                            organizationId={organization.id}
                            onClose={close}
                        />
                    )}
                    {row && dialog?.kind === 'Tags' && tags && (
                        <SolutionTags
                            organizationId={organization.id}
                            tags={tags}
                            solution={row}
                            onSaved={invalidate}
                            onClose={close}
                        />
                    )}
                    {row && dialog?.kind === 'Update' && (
                        <DeploymentReview item={row} onSaved={invalidate} onClose={close} />
                    )}
                    {row && dialog?.kind === 'Logs' && <SolutionLogsDialog solutionId={row.id} onClose={close} />}
                </>
            )}
        </>
    );
}
