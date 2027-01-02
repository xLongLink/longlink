<script lang="ts">
    import { api } from '@/lib/api';
    import * as schema from '@/lib/generated/platform-api-v1/zod.gen';
    import Form from '@/site/Form.svelte';
    import type { Page } from '@/site/routes/settings';
    let {
        path,
        rows,
        maintain,
        refresh
    }: {
        path: string;
        rows: ReturnType<typeof schema.zRegistryResponse.parse>[];
        maintain: boolean;
        refresh: Page['refresh'];
    } = $props();
</script>

<h1>Private registries</h1>
{#if maintain}
    <Form
        label="Connect registry"
        submit={async (data) => {
            await api(path, 'POST', schema.zRegistryCreateWritable.parse(Object.fromEntries(data)));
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
                    await api(`${path}/${row.id}`, 'DELETE');
                    await refresh();
                }}
            />
        {/if}
    </section>
{/each}
