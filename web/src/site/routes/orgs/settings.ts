import { read } from '@/lib/api';
import * as schema from '@/lib/generated/platform-api-v1/zod.gen';
import { canMaintain } from '@/site/permissions';
import { billing } from '@/site/routes/orgs/billing';
import General from '@/site/routes/orgs/General.svelte';
import Member from '@/site/routes/orgs/Member.svelte';
import type { SettingsPanel } from '@/site/routes/orgs/navigation';
import { membership, people } from '@/site/routes/orgs/people';
import Registries from '@/site/routes/orgs/Registries.svelte';
import type { Page } from '@/site/routes/settings';
import { view } from '@/site/view';

export async function organization(id: string, panel: SettingsPanel, hash: string, page: Page) {
    const { signal, navigate, refresh } = page;
    const account = page.user.id;
    const base = `/api/v1/organizations/${id}`;
    const leave = () => navigate('/user/organizations', { refresh: true });
    if (panel === 'members') {
        const { organization, role, member, directory } = await people(id, signal, account, hash);
        return { content: view(Member, { page, base, member, organization, role, leave }), directory };
    }
    const { organization, role } = await membership(id, signal, account);
    if (panel === 'general') return { content: view(General, { organization, role, base, leave, account }) };
    if (panel === 'private-registries') {
        const path = `${base}/registries`;
        const rows = await read(path, schema.zRegistryResponse.array(), signal, account);
        return { content: view(Registries, { path, rows, maintain: canMaintain(role), refresh, account }) };
    }
    return { content: await billing(panel, base, role === 'owner', page) };
}
