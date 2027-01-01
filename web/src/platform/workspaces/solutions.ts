import { z } from 'zod';

import type { zUserOrganizationMembership } from '@/lib/generated/platform-api-v1/zod.gen';
import { canMaintain } from '@/platform/permissions';
import type { Project } from '@/session';
import { available } from '@/solutions/catalog';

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

export function workspaceSolutions(
    user: string,
    membership: Membership,
    project: Project,
    create: (created: (id: string) => void) => void
) {
    const organization = membership.organization.id;
    const key = storageKey(user, organization, project);
    return {
        available: (signal: AbortSignal) => available(organization, signal),
        installed: () => linkedIds(key),
        install(id: string) {
            const ids = linkedIds(key);
            if (!ids.includes(id)) localStorage.setItem(key, JSON.stringify([...ids, id]));
        },
        create: canMaintain(membership.role) ? create : undefined
    };
}

export function installed(user: string, organization: string, project: Project) {
    return user && organization ? linkedIds(storageKey(user, organization, project)) : [];
}
