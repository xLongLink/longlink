import { html } from 'lit';

import { api, read } from '@/lib/api';
import * as schema from '@/lib/generated/platform-api-v1/zod.gen';
import { adminPages } from '@/platform/admin';
import { action, form } from '@/platform/forms';
import { administration } from '@/platform/routes/administration';
import { organization } from '@/platform/routes/orgs/settings';

export interface Page {
    user: ReturnType<typeof schema.zCurrentUser.parse>;
    organizations: { id: string; name: string }[];
    signal: AbortSignal;
    navigate(href: string): void;
    refresh(): Promise<void>;
}

function account({ user, refresh, signal }: Page) {
    return html`<h1>Account</h1>
        <p>${user.email}</p>
        ${form(
            html`<label>Username<input name="name" required maxlength="255" .value=${user.name} /></label>
                <label
                    >Appearance<select name="theme">
                        ${schema.zCurrentUser.shape.theme.options.map((theme) => html`<option ?selected=${theme === user.theme} value=${theme}>${theme}</option>`)}
                    </select></label
                >`,
            async (data) => {
                const response = await api(
                    '/api/v1/me',
                    'PATCH',
                    { name: String(data.get('name')).trim(), theme: data.get('theme') },
                    signal
                );
                schema.zCurrentUser.parse(await response.json());
                await refresh();
            },
            'Save changes'
        )}`;
}

async function organizations({ organizations, signal, refresh }: Page) {
    const path = '/api/v1/me/invitations';
    const invitations = await read(path, schema.zUserOrganizationInvitation.array(), signal);
    return html`<h1>Organizations</h1>
        <button @click=${() => document.querySelector('dialog')?.showModal()}>Create organization</button>
        ${organizations.map((org) => html`<a href=${`/orgs/${org.id}/settings`}>${org.name}</a>`)}
        <h2>Invitations</h2>
        ${
            invitations.length
                ? invitations.map(
                      ({ id, organization, role }) =>
                          html` <section>
                              ${organization.name} · ${role}
                              ${action(
                                  'Accept',
                                  async () => {
                                      await api(`${path}/${id}/accept`, 'POST');
                                      await refresh();
                                  },
                                  `Join ${organization.name}?`
                              )}
                              ${action(
                                  'Decline',
                                  async () => {
                                      await api(`${path}/${id}`, 'DELETE');
                                      await refresh();
                                  },
                                  `Decline the invitation to ${organization.name}?`
                              )}
                          </section>`
                  )
                : 'No invitations.'
        }`;
}

export async function settings(page: Page) {
    const path = location.pathname.replace(/\/$/, '');
    if (path === '/user/settings') return account(page);
    if (path === '/user/organizations') return await organizations(page);
    const org = path.match(/^\/orgs\/([0-9a-f-]{36})\/settings$/i);
    if (org) return await organization(org[1], page);
    const admin = adminPages.find((item) => path === `/admin/${item.path}`);
    if (admin && page.user.administrator) return await administration(admin, page);
    return html`<h1>Page not found</h1>`;
}
