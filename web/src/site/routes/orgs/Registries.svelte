<script lang="ts">
    import { api } from '@/lib/api';
    import * as schema from '@/lib/generated/platform-api-v1/zod.gen';
    import Form from '@/site/Form.svelte';
    import type { Page } from '@/site/routes/settings';
    let {
        path,
        rows,
        maintain,
        account,
        refresh
    }: {
        path: string;
        rows: ReturnType<typeof schema.zRegistryResponse.parse>[];
        maintain: boolean;
        account: string;
        refresh: Page['refresh'];
    } = $props();
</script>

<h1>Private registries</h1>
{#if maintain}
    <Form
        label="Connect registry"
        submit={async (data) => {
            const body = schema.zRegistryCreateWritable.parse(Object.fromEntries(data));
            await api(path, 'POST', body, undefined, account);
            await refresh();
        }}
    >
        <label>
            GitHub Container Registry personal access token (classic)
            <input name="credential" type="password" autocomplete="off" required maxlength="4096" />
        </label>
    </Form>
{/if}
{#each rows as row}
    <section>
        {row.host} · {row.username}

        {#if maintain}
            <Form
                label="Disconnect"
                question={`Disconnect ${row.username}?`}
                submit={async () => {
                    await api(`${path}/${row.id}`, 'DELETE', undefined, undefined, account);
                    await refresh();
                }}
            />
        {/if}
    </section>
{/each}
