import { html } from 'lit';

import { api, read } from '@/lib/api';
import * as schema from '@/lib/generated/platform-api-v1/zod.gen';
import { action, form } from '@/platform/forms';
import type { Page } from '@/platform/routes/settings';

const listings = {
    users: schema.zPageAdminUserSummary,
    organizations: schema.zPageOrganizationIdentity,
    compute: schema.zPageComputeRegistryResponse,
    operations: schema.zPageOperationResponse
};

function register({ refresh, signal }: Page) {
    return html`<details>
        <summary>Register compute</summary>
        ${form(
            html`<label>Name<input name="name" required maxlength="128" /></label>
                <label>Gateway URL<input name="gateway_url" type="url" required /></label>
                <label>Storage endpoint<input name="storage_endpoint" required /></label>
                <label>Kubeconfig file<input type="file" name="file" accept=".yaml,.yml" /></label>
                <label>Kubeconfig<textarea name="kubeconfig"></textarea></label>`,
            async (data) => {
                const file = data.get('file');
                if (file instanceof File && file.size) data.set('kubeconfig', await file.text());
                data.delete('file');
                await api('/api/v1/computes', 'POST', Object.fromEntries(data), signal);
                await refresh();
            },
            'Register'
        )}
    </details>`;
}

export async function administration({ path, label }: { path: keyof typeof listings; label: string }, page: Page) {
    const params = new URLSearchParams(location.search);
    const index = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);
    const search = params.get('search') ?? '';
    const base = `/api/v1/${path === 'compute' ? 'computes' : path}`;
    const query = new URLSearchParams({ page: String(index), page_size: '25', search });
    const { items, total } = await read(base + '?' + query, listings[path], page.signal);
    function go(number: number, text = search) {
        params.set('page', String(number));
        params.set('search', text);
        page.navigate(location.pathname + '?' + params);
    }
    return html`<h1>${label}</h1>
        ${form(html`<label>Search<input name="search" type="search" .value=${search} /></label>`, async (data) => go(1, String(data.get('search')).trim()), 'Search')}
        ${path === 'compute' ? register(page) : null}
        ${items.map((row) => {
            const title = 'name' in row ? row.name : `${row.kind} · ${row.resource_name ?? row.target_id}`;
            return html`<section>
                <details>
                    <summary>${title} ${'status' in row ? row.status : ''} ${'email' in row ? row.email : ''}</summary>
                    <dl>
                        ${Object.entries(row)
                            .filter(([, value]) => value != null)
                            .map(
                                ([key, value]) =>
                                    html`<dt>${key.replaceAll('_', ' ')}</dt>
                                        <dd>${String(value)}</dd>`
                            )}
                    </dl>
                    ${path === 'organizations' ? html`<a href=${`/editor/orgs/${row.id}/settings`}>Settings</a>` : null}
                    ${
                        path === 'organizations' || path === 'compute'
                            ? action(
                                  'Delete',
                                  async () => {
                                      await api(`${base}/${row.id}`, 'DELETE');
                                      await page.refresh();
                                  },
                                  `Delete ${title}?`
                              )
                            : null
                    }
                </details>
            </section>`;
        })}
        <div class="flex items-center gap-4">
            <button ?disabled=${index === 1} @click=${() => go(index - 1)}>Previous</button>
            Page ${index} · ${total} results
            <button ?disabled=${index * 25 >= total} @click=${() => go(index + 1)}>Next</button>
        </div>`;
}
