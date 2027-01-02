<script lang="ts">
    import { zEditorPreferences } from '@/lib/generated/platform-api-v1/zod.gen';
    import type { Session } from '@/workbench/browser/session';

    const settings = zEditorPreferences.shape;

    let {
        preferences,
        renderProfile,
        editorSettings,
        dialog
    }: {
        preferences: NonNullable<Session['account']['preferences']>;
        renderProfile: Session['account']['renderProfile'];
        editorSettings?: () => void;
        dialog: HTMLDialogElement;
    } = $props();
    const keys = Object.keys(settings) as (keyof typeof settings)[];
    const groups = Map.groupBy(keys, (key) => key.split('.')[0]);
    function field(key: keyof typeof settings) {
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
        return { name, options, value, schema, change };
    }
</script>

{#snippet preference(key: keyof typeof settings)}
    {@const { name, options, value, schema, change } = field(key)}
    <label>
        {name[0].toUpperCase() + name.slice(1).toLowerCase()}

        {#if options}
            <select onchange={change}>
                <option value="">Default</option>

                {#each options as option}
                    <option value={String(option)} selected={value === option}>
                        {option === true ? 'On' : option === false ? 'Off' : option}
                    </option>
                {/each}
            </select>
        {:else}
            {#if schema.type === 'number'}
                <input
                    type="number"
                    placeholder="Default"
                    min={schema.minValue}
                    max={schema.maxValue}
                    step={schema.isInt ? 1 : 'any'}
                    value={String(value)}
                    onchange={change}
                />
            {:else}
                <input
                    placeholder="Default"
                    maxlength={schema.type === 'string' ? schema.maxLength : undefined}
                    value={String(value)}
                    onchange={change}
                />
            {/if}
        {/if}
    </label>
{/snippet}
<header class="flex items-center justify-between">
    <h1>Settings</h1>
    <button onclick={() => dialog.close()}>Close</button>
</header>
<section class="[&_form:has([role=alert]:empty)_button]:hidden" {@attach renderProfile}></section>
{#if editorSettings}
    <button
        onclick={() => {
            dialog.close();
            editorSettings();
        }}
    >
        All editor settings
    </button>
{/if}
{#each Array.from(groups) as [group, entries]}
    <details class="border-t pt-3">
        <summary class="font-semibold">{group[0].toUpperCase() + group.slice(1)}</summary>

        {#each entries as key}{@render preference(key)}
        {/each}
    </details>
{/each}
