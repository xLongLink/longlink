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

    let blocked = $state(false);

    function refreshCards() {
        void page.refresh();
    }

    async function checkout() {
        const { signal } = page;
        if (signal.aborted) return;
        const tab = window.open('', '_blank');
        if (!tab || tab.closed) {
            blocked = true;
            return;
        }
        blocked = false;

        const close = () => tab.close();
        signal.addEventListener('abort', close);
        try {
            tab.opener = null;
            const response = await api(`${base}/cards/checkout`, 'POST', undefined, signal, page.user.id);
            const { url } = schema.zPaymentRedirect.parse(await response.json());
            if (signal.aborted || tab.closed) return;
            if (!/^https?:\/\//i.test(url)) throw new Error('Invalid checkout URL');
            tab.location.replace(url);
            window.addEventListener('focus', refreshCards, { once: true, signal });
        } catch (error) {
            if (signal.aborted) return;
            close();
            throw error;
        } finally {
            signal.removeEventListener('abort', close);
        }
    }
</script>

{#if !owner}
    <h1>Payment methods</h1>
    <p>An organization owner can view and register cards.</p>
{:else if !cards}
    <h1>Payment methods</h1>
    <p>Card registration is disabled.</p>
{:else}
    <h1>Payment methods</h1>
    <Form label="Add card" submit={checkout} />
    {#if blocked}
        <p role="alert">Allow pop-ups for this site and try again.</p>
    {/if}

    {#each cards as card}
        <section>
            {card.brand} •••• {card.last4} · {card.exp_month}/{card.exp_year}
            {card.is_default ? 'Default' : ''}
        </section>
    {/each}
{/if}
