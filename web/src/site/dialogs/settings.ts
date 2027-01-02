import { html, render } from 'lit';

import { zEditorPreferences } from '@/lib/generated/platform-api-v1/zod.gen';
import type { Session } from '@/workbench/browser/session';

const settings = zEditorPreferences.shape;

function preference(key: keyof typeof settings, preferences: NonNullable<Session['account']['preferences']>) {
    const schema = settings[key].unwrap().unwrap();
    const value = preferences.values[key] ?? '';
    const name = key
        .slice(key.indexOf('.') + 1)
        .replaceAll('.', ' ')
        .replace(/([A-Z])/g, ' $1');
    const change = (event: Event) => {
        const field = event.currentTarget as HTMLInputElement | HTMLSelectElement;
        if (!field.reportValidity()) return;
        const raw = field.value;
        const next = !raw
            ? undefined
            : schema.type === 'number'
              ? Number(raw)
              : schema.type === 'boolean'
                ? raw === 'true'
                : raw;
        preferences.change(key, next);
    };
    const options = schema.type === 'enum' ? schema.options : schema.type === 'boolean' ? [true, false] : null;
    return html`<label>
        ${name[0].toUpperCase() + name.slice(1).toLowerCase()}
        ${
            options
                ? html`<select @change=${change}>
                      <option value="">Default</option>
                      ${options.map((option) => html`<option value=${String(option)} ?selected=${value === option}>${option === true ? 'On' : option === false ? 'Off' : option}</option>`)}
                  </select>`
                : schema.type === 'number'
                  ? html`<input
                        type="number"
                        placeholder="Default"
                        min=${schema.minValue}
                        max=${schema.maxValue}
                        step=${schema.isInt ? 1 : 'any'}
                        .value=${String(value)}
                        @change=${change}
                    />`
                  : html`<input
                        placeholder="Default"
                        maxlength=${schema.type === 'string' ? schema.maxLength : null}
                        .value=${String(value)}
                        @change=${change}
                    />`
        }
    </label>`;
}

export function openSettings(account: Session['account'], editorSettings?: () => void) {
    const { user, preferences } = account;
    if (!user || !preferences) return;
    const dialog = document.createElement('dialog');
    dialog.className =
        'settings m-auto max-h-[85dvh] w-[min(94vw,520px)] rounded-lg border bg-background p-6 text-inherit shadow-xl';
    dialog.setAttribute('aria-label', 'Settings');
    const keys = Object.keys(settings) as (keyof typeof settings)[];
    const groups = Map.groupBy(keys, (key) => key.split('.')[0]);
    render(
        html`<header class="flex items-center justify-between">
                <h1>Settings</h1>
                <button @click=${() => dialog.close()}>Close</button>
            </header>
            <section class="[&_form:has([role=alert]:empty)_button]:hidden"></section>
            ${
                editorSettings
                    ? html`<button
                          @click=${() => {
                              dialog.close();
                              editorSettings();
                          }}
                      >
                          All editor settings
                      </button>`
                    : null
            }
            ${Array.from(
                groups,
                ([group, entries]) =>
                    html`<details class="border-t pt-3">
                        <summary class="font-semibold">${group[0].toUpperCase() + group.slice(1)}</summary>
                        ${entries.map((key) => preference(key, preferences))}
                    </details>`
            )}`,
        dialog
    );
    account.renderProfile(dialog.querySelector('section')!);
    const changed = () => {
        if (account.user?.id !== user.id) dialog.close();
    };
    account.addEventListener('change', changed);
    dialog.onclose = () => {
        account.removeEventListener('change', changed);
        dialog.remove();
    };
    document.body.append(dialog);
    dialog.showModal();
}
