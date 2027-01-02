import { html } from 'lit';

import { api } from '@/lib/api';
import { zCurrentUser } from '@/lib/generated/platform-api-v1/zod.gen';
import { form } from '@/site/forms';

type User = ReturnType<typeof zCurrentUser.parse>;

export function profile(user: User, saved: (user: User) => void) {
    const save = (event: Event) => (event.currentTarget as HTMLLabelElement).closest('form')?.requestSubmit();
    return html`<h2>Account</h2>
        <p>${user.email}</p>
        ${form(
            html`<label @change=${save}
                    >Username<input name="name" required maxlength="255" .value=${user.name}
                /></label>
                <label @change=${save}
                    >Appearance<select name="theme">
                        ${zCurrentUser.shape.theme.options.map((theme) => html`<option ?selected=${theme === user.theme} value=${theme}>${theme}</option>`)}
                    </select></label
                >`,
            async (data) => {
                const response = await api('/api/v1/me', 'PATCH', {
                    name: String(data.get('name')).trim(),
                    theme: data.get('theme')
                });
                saved(zCurrentUser.parse(await response.json()));
            },
            'Retry'
        )}`;
}
