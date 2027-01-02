import { html, type TemplateResult } from 'lit';

import { api, read } from '@/lib/api';
import * as schema from '@/lib/generated/platform-api-v1/zod.gen';
import { adminPages } from '@/site/admin';
import { action } from '@/site/forms';
import { administration } from '@/site/routes/administration';
import { organization } from '@/site/routes/orgs/settings';

export interface Page {
    showDirectory?(directory: TemplateResult): void;
    user: ReturnType<typeof schema.zCurrentUser.parse>;
    organizations: { id: string; name: string }[];
    signal: AbortSignal;
    createOrganization(): void;
    navigate(href: string, options?: { refresh: boolean }): void;
    refresh(scope?: 'account'): Promise<void>;
}

async function organizations({ organizations, signal, refresh, createOrganization }: Page) {
    const path = '/api/v1/me/invitations';
    const invitations = await read(path, schema.zUserOrganizationInvitation.array(), signal);
    return html`<h1>Organizations</h1>
        <button @click=${createOrganization}>Create organization</button>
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
                                      await refresh('account');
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

export async function settings(path: string, page: Page) {
    if (path === '/user/organizations') return await organizations(page);
    const org = path.match(/^\/orgs\/([0-9a-f-]{36})\/settings$/i);
    if (org) return await organization(org[1], page);
    const admin = adminPages.find((item) => path === `/admin/${item.path}`);
    if (admin && page.user.administrator) return await administration(admin, page);
    return html`<h1>Page not found</h1>`;
}
