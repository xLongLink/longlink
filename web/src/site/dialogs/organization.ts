import { html } from 'lit';
import type { Ref } from 'lit/directives/ref.js';

import { api } from '@/lib/api';
import { zOrganizationCreate } from '@/lib/generated/platform-api-v1/zod.gen';
import { actions, formDialog } from '@/site/dialogs/dialog';
import { form } from '@/site/forms';

export function organization(dialog: Ref<HTMLDialogElement>, refresh: () => Promise<void>) {
    const close = () => dialog.value?.close();
    return formDialog(
        dialog,
        'Create organization',
        'organization',
        form(
            html`<label
                    >Name<input name="name" autofocus required maxlength=${zOrganizationCreate.shape.name.maxLength}
                /></label>
                ${actions('Create', close)}`,
            async (data) => {
                await api('/api/v1/organizations', 'POST', { name: String(data.get('name')).trim() });
                close();
                await refresh();
            }
        )
    );
}
