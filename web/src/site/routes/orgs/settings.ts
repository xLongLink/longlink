import { html } from 'lit';

import { api, read } from '@/lib/api';
import * as schema from '@/lib/generated/platform-api-v1/zod.gen';
import { action, form } from '@/site/forms';
import { assignableRoleSchema, canMaintain, canManageMember } from '@/site/permissions';
import { billing } from '@/site/routes/orgs/billing';
import { settingsPanel } from '@/site/routes/orgs/navigation';
import { membership, people } from '@/site/routes/orgs/people';
import type { Page } from '@/site/routes/settings';

export async function organization(id: string, page: Page) {
    const { signal, navigate, refresh, user } = page;
    const base = `/api/v1/organizations/${id}`;
    const panel = settingsPanel(location.hash);
    const leave = () => navigate('/user/organizations', { refresh: true });
    if (panel === 'members') {
        const { organization, role, member, directory } = await people(id, signal, location.hash);
        page.showDirectory?.(directory);
        if (!member) return html`<p>Member not found.</p>`;
        const { id: memberId, name, email } = member.user;
        const roles = assignableRoleSchema.options;
        const path = `${base}/members/${memberId}`;
        return html`<h1>${name}</h1>
            <p>${email}</p>
            <section>
                Role: ${member.role} ${member.role}
                ${
                    canManageMember(role, member.role)
                        ? html`
                              ${form(
                                  html`<label
                                      >Role<select name="role" required>
                                          <option value="">Choose role</option>
                                          ${roles.filter((value) => value !== member.role).map((value) => html`<option>${value}</option>`)}
                                      </select></label
                                  >`,
                                  async (data) => {
                                      const next = assignableRoleSchema.parse(data.get('role'));
                                      if (!confirm(`Change ${name} to ${next}?`)) return;
                                      await api(path, 'PATCH', { role: next });
                                      await refresh();
                                  },
                                  'Change role'
                              )}
                              ${action(
                                  'Remove member',
                                  async () => {
                                      await api(path, 'DELETE');
                                      if (user.id === memberId) leave();
                                      else navigate(`/orgs/${id}/settings#members`);
                                  },
                                  `Remove ${name} from ${organization.name}?`
                              )}
                          `
                        : null
                }
            </section>`;
    }
    const { organization, role } = await membership(id, signal);
    const owner = role === 'owner';
    const maintain = canMaintain(role);
    if (panel === 'general')
        return html`<h1>General</h1>
            <p>${organization.name} · ${role}</p>
            ${
                owner
                    ? html`<h2>Danger zone</h2>
                          ${action(
                              'Delete organization',
                              async () => {
                                  await api(base, 'DELETE');
                                  leave();
                              },
                              `Permanently delete ${organization.name} and its data?`
                          )}`
                    : null
            }`;
    if (panel === 'private-registries') {
        const path = `${base}/registries`;
        const rows = await read(path, schema.zRegistryResponse.array(), signal);
        return html`<h1>Private registries</h1>
            ${
                maintain
                    ? form(
                          html`<label
                              >GitHub Container Registry personal access token (classic)
                              <input name="credential" type="password" autocomplete="off" required maxlength="4096"
                          /></label>`,
                          async (data) => {
                              await api(path, 'POST', schema.zRegistryCreateWritable.parse(Object.fromEntries(data)));
                              await refresh();
                          },
                          'Connect registry'
                      )
                    : null
            }
            ${rows.map(
                (row) =>
                    html`<section>
                        ${row.host} · ${row.username}
                        ${
                            maintain
                                ? action(
                                      'Disconnect',
                                      async () => {
                                          await api(`${path}/${row.id}`, 'DELETE');
                                          await refresh();
                                      },
                                      `Disconnect ${row.username}?`
                                  )
                                : null
                        }
                    </section>`
            )}`;
    }
    return await billing(panel, base, owner, page);
}
