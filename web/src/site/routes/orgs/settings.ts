import { read } from '@/lib/api';
import * as schema from '@/lib/generated/platform-api-v1/zod.gen';
import { canMaintain } from '@/site/permissions';
import { billing } from '@/site/routes/orgs/billing';
import General from '@/site/routes/orgs/General.svelte';
import Member from '@/site/routes/orgs/Member.svelte';
import { settingsPanel } from '@/site/routes/orgs/navigation';
import { membership, people } from '@/site/routes/orgs/people';
import Registries from '@/site/routes/orgs/Registries.svelte';
import type { Page } from '@/site/routes/settings';
import { view } from '@/site/view';

export async function organization(id: string, page: Page) {
    const { signal, navigate, refresh } = page;
    const base = `/api/v1/organizations/${id}`;
    const panel = settingsPanel(location.hash);
    const leave = () => navigate('/user/organizations', { refresh: true });
    if (panel === 'members') {
        const { organization, role, member, directory } = await people(id, signal, location.hash);
        return { content: view(Member, { page, id, base, member, organization, role, leave }), directory };
    }
    const { organization, role } = await membership(id, signal);
    const owner = role === 'owner';
    if (panel === 'general') return { content: view(General, { organization, role, base, owner, leave }) };
    if (panel === 'private-registries') {
        const path = `${base}/registries`;
        const rows = await read(path, schema.zRegistryResponse.array(), signal);
        return { content: view(Registries, { path, rows, maintain: canMaintain(role), refresh }) };
    }
    return { content: await billing(panel, base, owner, page) };
}
