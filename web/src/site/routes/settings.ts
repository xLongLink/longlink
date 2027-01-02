import { read } from '@/lib/api';
import * as schema from '@/lib/generated/platform-api-v1/zod.gen';
import { adminPages } from '@/site/admin';
import type { SiteRoute } from '@/site/paths';
import { administration } from '@/site/routes/administration';
import Invitations from '@/site/routes/Invitations.svelte';
import Missing from '@/site/routes/Missing.svelte';
import { organization } from '@/site/routes/orgs/settings';
import { type View, view } from '@/site/view';

export type SettingsPage = { content: View; directory?: View };

export interface Page {
    user: ReturnType<typeof schema.zCurrentUser.parse>;
    signal: AbortSignal;
    navigate(href: string, options?: { refresh: boolean }): void;
    refresh(scope?: 'account'): Promise<void>;
}

export async function settings(route: SiteRoute, page: Page): Promise<SettingsPage> {
    const { path, requested, panel, hash } = route;
    if (path === '/user/organizations') {
        const invitationsPath = '/api/v1/me/invitations';
        const invitations = await read(
            invitationsPath,
            schema.zUserOrganizationInvitation.array(),
            page.signal,
            page.user.id
        );
        return { content: view(Invitations, { page, path: invitationsPath, invitations }) };
    }
    if (requested && panel) return await organization(requested, panel, hash, page);
    const admin = adminPages.find((item) => path === `/admin/${item.path}`);
    if (admin && page.user.administrator) return await administration(admin, route, page);
    return { content: view(Missing, {}) };
}
