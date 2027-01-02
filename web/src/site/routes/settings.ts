import { read } from '@/lib/api';
import * as schema from '@/lib/generated/platform-api-v1/zod.gen';
import { adminPages } from '@/site/admin';
import { administration } from '@/site/routes/administration';
import Missing from '@/site/routes/Missing.svelte';
import Organizations from '@/site/routes/Organizations.svelte';
import { organization } from '@/site/routes/orgs/settings';
import { view } from '@/site/view';
import type { View } from '@/site/view';

export interface Page {
    showDirectory?(directory: View): void;
    user: ReturnType<typeof schema.zCurrentUser.parse>;
    organizations: { id: string; name: string }[];
    signal: AbortSignal;
    createOrganization(): void;
    navigate(href: string, options?: { refresh: boolean }): void;
    refresh(scope?: 'account'): Promise<void>;
}

async function organizations(page: Page) {
    const path = '/api/v1/me/invitations';
    const invitations = await read(path, schema.zUserOrganizationInvitation.array(), page.signal);
    return view(Organizations, { page, path, invitations });
}
export async function settings(path: string, page: Page) {
    if (path === '/user/organizations') return await organizations(page);
    const org = path.match(/^\/orgs\/([0-9a-f-]{36})\/settings$/i);
    if (org) return await organization(org[1], page);
    const admin = adminPages.find((item) => path === `/admin/${item.path}`);
    if (admin && page.user.administrator) return await administration(admin, page);
    return view(Missing, {});
}
