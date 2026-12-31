import { useQuery } from '@tanstack/react-query';
import { Button, Dialog, Stack, Text } from '@xlonglink/core/ui';
import { Link } from 'react-router';
import { z } from 'zod';

import {
    zOrganizationSolutionSummary,
    type zUserOrganizationMembership
} from '@/lib/generated/platform-api-v1/zod.gen';
import { useApiInvalidation } from '@/lib/hooks/use-api-invalidation';
import { useNotification } from '@/lib/notifications';
import { apiQueryOptions } from '@/lib/react-query';
import { useAuthenticatedUser, useCurrentUser } from '@/platform/hooks/use-user';
import { canMaintain } from '@/platform/permissions';
import CreateSolution from '@/platform/routes/orgs/dialogs/create-solution';

import type { Project } from '../../../editor/src/session';

export type Membership = z.output<typeof zUserOrganizationMembership>;

function storageKey(user: string, organization: string, project: Project) {
    return `vswork.solutions:${user}:${organization}:${project.origin}/${encodeURIComponent(project.workspace.name)}`;
}

function linkedIds(key: string): string[] {
    try {
        const saved: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
        return z.array(z.uuid()).parse(saved);
    } catch {
        return [];
    }
}

export function WorkspaceSolutions({ project, membership }: { project: Project; membership: Membership }) {
    const user = useAuthenticatedUser();
    const { id } = membership.organization;
    const ids = linkedIds(storageKey(user.id, id, project));
    const { data } = useQuery({
        ...apiQueryOptions(`/api/v1/organizations/${id}/solutions`, zOrganizationSolutionSummary.array()),
        enabled: ids.length > 0,
        throwOnError: false
    });
    return data
        ?.filter((solution) => ids.includes(solution.id))
        .map((solution) => (
            <Link
                key={solution.id}
                to={`/editor/orgs/${id}/solutions/${solution.id}`}
                className="flex min-w-0 items-center gap-2 border-b py-2 pr-3 pl-10 hover:bg-muted"
            >
                <i aria-hidden className="codicon codicon-extensions" />
                <span className="truncate">{solution.name}</span>
            </Link>
        ));
}

interface DialogProps {
    project: Project;
    membership?: Membership;
    onClose: () => void;
}

export function WorkspaceSolutionDialog({ project, membership, onClose }: DialogProps) {
    const { data: user } = useCurrentUser();
    const notify = useNotification();
    const id = membership?.organization.id;
    const invalidate = useApiInvalidation(`/api/v1/organizations/${id}/solutions`);
    if (!user || !membership || !id || !canMaintain(membership.role)) {
        return (
            <Dialog
                open
                title="Create solution"
                onOpenChange={(open) => {
                    if (!open) onClose();
                }}
            >
                <Stack gap={4}>
                    <Text>
                        {!user
                            ? 'Sign in and connect to this workspace under an organization to create a solution.'
                            : !membership
                              ? 'Connect to this workspace under an organization to create a solution.'
                              : `You need maintainer access in ${membership.organization.name} to create a solution.`}
                    </Text>
                    <Button onClick={onClose}>Close</Button>
                </Stack>
            </Dialog>
        );
    }

    async function saved(solutionId?: string) {
        await invalidate();
        if (solutionId && user && id) {
            const key = storageKey(user.id, id, project);
            try {
                localStorage.setItem(key, JSON.stringify([...linkedIds(key), solutionId]));
                notify(`Solution created. Find it under ${project.workspace.name} in Connected editors.`);
                return;
            } catch {
                // The organization solution was already created.
            }
        }
        notify('Solution created, but the workspace shortcut could not be saved.');
    }

    return <CreateSolution organizationId={id} workspace={project.workspace.name} onSaved={saved} onClose={onClose} />;
}
