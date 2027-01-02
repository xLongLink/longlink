import { html, nothing } from 'lit';

import { api, read } from '@/lib/api';
import * as schema from '@/lib/generated/platform-api-v1/zod.gen';
import { action, form } from '@/site/forms';
import type { Page } from '@/site/routes/settings';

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

export async function administration(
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
    page.showDirectory?.(html`
        <div class="px-3 leading-8 font-medium">${label}</div>
        <form
            class="mx-3 mb-2"
            @submit=${(event: SubmitEvent) => {
                event.preventDefault();
                const data = new FormData(event.currentTarget as HTMLFormElement);
                go(1, String(data.get('search')).trim());
            }}
        >
            <input
                class="w-full rounded border bg-background px-2 py-1"
                type="search"
                name="search"
                aria-label=${prompt}
                placeholder=${prompt}
                .value=${search}
            />
        </form>
        ${rows.map(
            ({ item, title }) =>
                html`<a
                    href=${`/admin/${path}${location.search}#${item.id}`}
                    title=${'email' in item ? item.email : title}
                    aria-current=${item === current?.item ? 'page' : nothing}
                >
                    <i class="codicon codicon-${icon}" aria-hidden="true"></i>
                    <span class="truncate">${title}</span>
                </a>`
        )}
        ${
            index > 1 || total > 25
                ? html`<div class="mt-2 flex items-center justify-between">
                      <button ?disabled=${index === 1} @click=${() => go(index - 1)}>Previous</button>
                      <span>${index}</span>
                      <button ?disabled=${index * 25 >= total} @click=${() => go(index + 1)}>Next</button>
                  </div>`
                : nothing
        }
    `);
    const registration = path === 'compute' ? register(page) : nothing;
    if (!current)
        return html`<h1>${label}</h1>
            <p>${items.length ? 'Selection not found.' : 'No results found.'}</p>
            ${registration}`;
    const { item: selected, title } = current;
    if ('email' in selected) {
        return html`<h1>${title}</h1>
            <p>${selected.email}</p>
            <dl>
                <dt>Role</dt>
                <dd>${selected.administrator ? 'Administrator' : 'User'}</dd>
                <dt>User ID</dt>
                <dd>${selected.id}</dd>
                <dt>Created</dt>
                <dd>${new Date(selected.created_at).toLocaleString()}</dd>
                ${
                    selected.avatar
                        ? html`<dt>Avatar</dt>
                              <dd>${selected.avatar}</dd>`
                        : nothing
                }
            </dl>`;
    }
    return html`<h1>${title}</h1>
        <dl>
            ${Object.entries(selected)
                .filter(([key, value]) => key !== 'name' && value != null)
                .map(
                    ([key, value]) =>
                        html`<dt>${key.replaceAll('_', ' ')}</dt>
                            <dd>${String(value)}</dd>`
                )}
        </dl>
        ${path === 'organizations' ? html`<a href=${`/orgs/${selected.id}/settings`}>Settings</a>` : null}
        ${
            path === 'organizations' || path === 'compute'
                ? action(
                      'Delete',
                      async () => {
                          await api(`${base}/${selected.id}`, 'DELETE');
                          go(items.length === 1 && index > 1 ? index - 1 : index);
                      },
                      `Delete ${title}?`
                  )
                : null
        }
        ${registration}`;
}
