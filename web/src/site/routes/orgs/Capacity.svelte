<script lang="ts">
    import { onMount } from 'svelte';

    import { api, read } from '@/lib/api';
    import * as schema from '@/lib/generated/platform-api-v1/zod.gen';
    import Form from '@/site/Form.svelte';
    import { type OrganizationUsage, sections } from '@/site/routes/orgs/capacity';
    import type { Page } from '@/site/routes/settings';
    let { base, usage, owner, page }: { base: string; usage: OrganizationUsage; owner: boolean; page: Page } = $props();
    const attempts = $state<Record<string, number>>({});

    onMount(() => {
        if (usage.status !== 'creating' && usage.database_state !== 'waking') return;
        const timer = setTimeout(() => {
            if (!page.signal.aborted) void page.refresh();
        }, 5000);
        return () => clearTimeout(timer);
    });
</script>

<h1>Usage</h1>
{#if usage.status === 'creating'}
    <p role="status">Applying capacity changes…</p>
{/if}
{#if usage.status === 'failed'}
    <p role="alert">Capacity update failed.</p>
{/if}
{#each Object.entries(sections) as [key, { title, fields }]}
    {@const editable = owner && usage.status !== 'creating' && (key === 'database' || usage.has_payment_method)}
    {@const sleeping = key === 'database' && usage.database_state !== 'available'}
    <section>
        <h2>{title}</h2>

        {#each fields as { label, field, scale, unit }}
            <p>{label}: {usage[field] / scale} {unit}</p>
        {/each}

        {#if sleeping}
            <p>
                Database {usage.database_state}
            </p>
        {:else if key !== 'compute'}
            {#key attempts[key]}
                {#await read(base + '/' + key, schema.zOrganizationByteUsage, page.signal, page.user.id)}Loading usage…
                {:then usage}
                    <p>
                        {(usage.space_used / 1024 ** 3).toFixed(3)} / {usage.quota_bytes / 1024 ** 3} GiB used
                    </p>
                {:catch}
                    <button onclick={() => (attempts[key] = (attempts[key] ?? 0) + 1)}>Usage unavailable. Retry</button>
                {/await}
            {/key}
        {/if}

        {#if editable}
            <details>
                <summary>Edit capacity</summary>
                <Form
                    label="Save capacity"
                    submit={async (data) => {
                        const allocation = { ...usage };
                        for (const { field, scale } of fields) allocation[field] = Number(data.get(field)) * scale;
                        const update = schema.zOrganizationUsageUpdate.parse(allocation);
                        if (!confirm(`Save ${title.toLowerCase()} capacity? This may change your bill.`)) return;
                        await api(`${base}/usage`, 'PATCH', update, undefined, page.user.id);
                        await page.refresh();
                    }}
                >
                    {#each fields as { field, label, unit, scale, step, minimum }}
                        <label>
                            {label} ({unit})
                            <input
                                type="number"
                                name={field}
                                required
                                min={minimum}
                                {step}
                                value={Math.max(minimum, Math.ceil(usage[field] / scale / step) * step)}
                            />
                        </label>
                    {/each}
                </Form>
            </details>
        {/if}
    </section>
{/each}
