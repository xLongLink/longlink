import { html } from 'lit';
import type { Ref } from 'lit/directives/ref.js';

import { api } from '@/lib/api';
import { actions, formDialog } from '@/site/dialogs/dialog';
import { form } from '@/site/forms';
import { assignableRoleSchema } from '@/site/permissions';

export function invitation(
    dialog: Ref<HTMLDialogElement>,
    invitations: string,
    allowAdmin: boolean,
    refresh: () => Promise<void>
) {
    const close = () => dialog.value?.close();
    const roles = assignableRoleSchema.options.filter((value) => value !== 'admin' || allowAdmin);
    return formDialog(
        dialog,
        'Invite member',
        'person-add',
        form(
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
                await refresh();
            }
        )
    );
}
