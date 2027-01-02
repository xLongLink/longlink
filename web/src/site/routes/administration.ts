import { read } from '@/lib/api';
import * as schema from '@/lib/generated/platform-api-v1/zod.gen';
import Administration from '@/site/routes/Administration.svelte';
import Directory from '@/site/routes/Directory.svelte';
import type { Page } from '@/site/routes/settings';
import { view } from '@/site/view';
const listings = {
    users: schema.zPageAdminUserSummary,
    organizations: schema.zPageOrganizationIdentity,
    compute: schema.zPageComputeRegistryResponse,
    operations: schema.zPageOperationResponse
};

export async function listing(
    { path, label, icon }: { path: keyof typeof listings; label: string; icon: string },
    page: Page
) {
    const params = new URLSearchParams(location.search);
    const index = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);
    const search = params.get('search') ?? '';
    const base = `/api/v1/${path === 'compute' ? 'computes' : path}`;
    const query = new URLSearchParams({ page: String(index), page_size: '25', search });
    function go(number: number, text = search) {
        params.set('page', String(number));
        params.set('search', text);
        page.navigate(location.pathname + '?' + params);
    }
    const { items, total } = await read(base + '?' + query, listings[path], page.signal);
    const rows = items.map((item) => ({
        item,
        title:
            'kind' in item
                ? `${item.kind} · ${item.resource_name ?? item.target_id}`
                : item.name || ('email' in item ? item.email : item.id)
    }));
    const current = location.hash ? rows.find(({ item }) => item.id === location.hash.slice(1)) : rows[0];
    const prompt = `Search ${label.toLowerCase()}`;
    return { path, label, icon, index, search, base, go, rows, total, current, prompt, page };
}
export async function administration(...args: Parameters<typeof listing>) {
    const data = await listing(...args);
    data.page.showDirectory?.(view(Directory, data));
    return view(Administration, data);
}
