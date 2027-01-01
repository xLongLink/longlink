import { html } from 'lit';

import { api, read } from '@/lib/api';
import * as schema from '@/lib/generated/platform-api-v1/zod.gen';
import { action, form } from '@/platform/forms';
import { assignableRoleSchema, canAdminister, canMaintain, canManageMember } from '@/platform/permissions';
import { billing } from '@/platform/routes/orgs/billing';
import { settingsPanel } from '@/platform/routes/orgs/navigation';
import type { Page } from '@/platform/routes/settings';

export async function organization(id: string, page: Page) {
    const { signal, navigate, refresh, user } = page;
    const base = `/api/v1/organizations/${id}`;
    const { organization, role } = await read(base, schema.zUserOrganizationMembership, signal);
    if (organization.id !== id) throw new Error('Unexpected organization');
    const panel = settingsPanel(location.hash);
    const owner = role === 'owner';
    const maintain = canMaintain(role);
    const leave = () => navigate('/editor/user/organizations');
    const roles = assignableRoleSchema.options;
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
    if (panel === 'members') {
        const members = await read(`${base}/members`, schema.zOrganizationMemberAccessResponse.array(), signal);
        return html`<h1>Members</h1>
            ${members.map((member) => {
                const { id, name } = member.user;
                const path = `${base}/members/${id}`;
                return html`<section>
                    <h2>${name}</h2>
                    ${member.role}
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
                                          if (user.id === id) leave();
                                          else await refresh();
                                      },
                                      `Remove ${name} from ${organization.name}?`
                                  )}
                              `
                            : null
                    }
                </section>`;
            })}`;
    }
    if (panel === 'invitations') {
        const path = `${base}/invitations`;
        const rows = await read(path, schema.zOrganizationInvitationResponse.array(), signal);
        return html`<h1>Invitations</h1>
            ${
                maintain
                    ? form(
                          html` <label>Email<input name="email" type="email" required /></label>
                              <label
                                  >Role<select name="role">
                                      ${roles.filter((value) => value !== 'admin' || canAdminister(role)).map((value) => html`<option ?selected=${value === 'write'}>${value}</option>`)}
                                  </select></label
                              >`,
                          async (data) => {
                              await api(path, 'POST', Object.fromEntries(data));
                              await refresh();
                          },
                          'Invite'
                      )
                    : null
            }
            ${rows.map(
                (row) =>
                    html`<section>
                        ${row.email} · ${row.role}
                        ${
                            maintain
                                ? action(
                                      'Revoke',
                                      async () => {
                                          await api(`${path}/${row.id}`, 'DELETE');
                                          await refresh();
                                      },
                                      `Revoke invitation to ${row.email}?`
                                  )
                                : null
                        }
                    </section>`
            )}`;
    }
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
