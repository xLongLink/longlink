import { html } from 'lit';
import type { Ref } from 'lit/directives/ref.js';
import { until } from 'lit/directives/until.js';

import { api, read } from '@/lib/api';
import * as schema from '@/lib/generated/platform-api-v1/zod.gen';
import { actions, formDialog } from '@/site/dialogs/dialog';
import { action, form, message } from '@/site/forms';
import { assignableRoleSchema } from '@/site/permissions';

export function invitation(
    dialog: Ref<HTMLDialogElement>,
    invitations: string,
    allowAdmin: boolean,
    signal: AbortSignal,
    refresh: () => void
) {
    const close = () => dialog.value?.close();
    const roles = assignableRoleSchema.options.filter((value) => value !== 'admin' || allowAdmin);
    return formDialog(
        dialog,
        'Invite member',
        'person-add',
        html` ${form(
            html`<label>Email<input name="email" type="email" autofocus required /></label>
                <label
                    >Role<select name="role">
                        ${roles.map((value) => html`<option ?selected=${value === 'write'}>${value}</option>`)}
                    </select></label
                >
                ${actions('Send invitation', close)}`,
            async (data) => {
                await api(invitations, 'POST', Object.fromEntries(data));
                close();
                refresh();
            }
        )}
        ${until(pendingInvitations(invitations, signal, refresh))}`
    );
}

async function pendingInvitations(invitations: string, signal: AbortSignal, refresh: () => void) {
    try {
        const rows = await read(invitations, schema.zOrganizationInvitationResponse.array(), signal);
        return html` ${rows.length ? html`<h2>Pending invitations</h2>` : null}
        ${rows.map(
            (row) =>
                html`<section>
                    ${row.email} · ${row.role}
                    ${action(
                        'Revoke',
                        async () => {
                            await api(`${invitations}/${row.id}`, 'DELETE');
                            refresh();
                        },
                        `Revoke invitation to ${row.email}?`
                    )}
                </section>`
        )}`;
    } catch (error) {
        return html`<p role="alert">${message(error)}</p>`;
    }
}
