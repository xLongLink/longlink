<script lang="ts">
    import { api } from '@/lib/api';
    import Form from '@/site/Form.svelte';
    import type { listing } from '@/site/routes/administration';
    let { page, label, current, path, rows, base, go, index }: Awaited<ReturnType<typeof listing>> = $props();
    const { refresh, signal } = page;
</script>

{#if !current}
    <h1>{label}</h1>
    <p>{rows.length ? 'Selection not found.' : 'No results found.'}</p>
{:else}
    {@const { item: selected, title } = current}
    {#if 'email' in selected}
        <h1>{title}</h1>
        <p>{selected.email}</p>
        <dl>
            <dt>Role</dt>
            <dd>{selected.administrator ? 'Administrator' : 'User'}</dd>
            <dt>User ID</dt>
            <dd>{selected.id}</dd>
            <dt>Created</dt>
            <dd>{new Date(selected.created_at).toLocaleString()}</dd>

            {#if selected.avatar}
                <dt>Avatar</dt>
                <dd>{selected.avatar}</dd>
            {/if}
        </dl>
    {:else}
        <h1>{title}</h1>
        <dl>
            {#each Object.entries(selected).filter(([key, value]) => key !== 'name' && value != null) as [key, value]}
                <dt>
                    {key.replaceAll('_', ' ')}
                </dt>
                <dd>{String(value)}</dd>
            {/each}
        </dl>

        {#if path === 'organizations'}
            <a href={`/orgs/${selected.id}/settings`}>Settings</a>
        {/if}

        {#if path === 'organizations' || path === 'compute'}
            <Form
                label="Delete"
                question={`Delete ${title}?`}
                submit={async () => {
                    await api(`${base}/${selected.id}`, 'DELETE', undefined, undefined, page.user.id);
                    go(rows.length === 1 && index > 1 ? index - 1 : index);
                }}
            />
        {/if}
    {/if}
{/if}
{#if path === 'compute'}
    <details>
        <summary>Register compute</summary>
        <Form
            label="Register"
            submit={async (data) => {
                const file = data.get('file');
                if (file instanceof File && file.size) data.set('kubeconfig', await file.text());
                data.delete('file');
                await api('/api/v1/computes', 'POST', Object.fromEntries(data), signal, page.user.id);
                await refresh();
            }}
        >
            <label>
                Name
                <input name="name" required maxlength="128" />
            </label>
            <label>
                Gateway URL
                <input name="gateway_url" type="url" required />
            </label>
            <label>
                Storage endpoint
                <input name="storage_endpoint" required />
            </label>
            <label>
                Kubeconfig file
                <input type="file" name="file" accept=".yaml,.yml" />
            </label>
            <label>
                Kubeconfig
                <textarea name="kubeconfig"></textarea>
            </label>
        </Form>
    </details>
{/if}
