import { read } from '@/lib/api';
import * as schema from '@/lib/generated/platform-api-v1/zod.gen';
import type { SiteRoute } from '@/site/paths';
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
    route: SiteRoute,
    page: Page
) {
    const params = new URLSearchParams(route.search);
    const index = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);
    const search = params.get('search') ?? '';
    const base = `/api/v1/${path === 'compute' ? 'computes' : path}`;
    const pageSize = 25;
    const query = new URLSearchParams({ page: String(index), page_size: String(pageSize), search });
    function go(number: number, text = search) {
        params.set('page', String(number));
        params.set('search', text);
        page.navigate(route.pathname + '?' + params);
    }
    const { items, total } = await read(base + '?' + query, listings[path], page.signal, page.user.id);
    const rows = items.map((item) => ({
        item,
        title:
            'kind' in item
                ? `${item.kind} · ${item.resource_name ?? item.target_id}`
                : item.name || ('email' in item ? item.email : item.id)
    }));
    const current = route.hash ? rows.find(({ item }) => item.id === route.hash.slice(1)) : rows[0];
    const prompt = `Search ${label.toLowerCase()}`;
    const hasPrevious = index > 1;
    const hasNext = index * pageSize < total;
    return { path, route, label, icon, index, search, base, go, rows, hasPrevious, hasNext, current, prompt, page };
}
export async function administration(...args: Parameters<typeof listing>) {
    const data = await listing(...args);
    return { content: view(Administration, data), directory: view(Directory, data) };
}
