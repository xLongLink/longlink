<script lang="ts">
    import { api } from '@/lib/api';
    import * as schema from '@/lib/generated/platform-api-v1/zod.gen';
    import Form from '@/site/Form.svelte';
    import type { Page } from '@/site/routes/settings';
    let {
        base,
        page,
        owner,
        cards
    }: { base: string; page: Page; owner: boolean; cards?: ReturnType<typeof schema.zPaymentCard.parse>[] } = $props();
</script>

{#if !owner}
    <h1>Payment methods</h1>
    <p>An organization owner can view and register cards.</p>
{:else if !cards}
    <h1>Payment methods</h1>
    <p>Card registration is disabled.</p>
{:else}
    <h1>Payment methods</h1>
    <Form
        label="Add card"
        submit={async () => {
            const response = await api(`${base}/cards/checkout`, 'POST', undefined, page.signal);
            location.assign(schema.zPaymentRedirect.parse(await response.json()).url);
        }}
    />

    {#each cards as card}
        <section>
            {card.brand} •••• {card.last4} · {card.exp_month}/{card.exp_year}
            {card.is_default ? 'Default' : ''}
        </section>
    {/each}
{/if}
