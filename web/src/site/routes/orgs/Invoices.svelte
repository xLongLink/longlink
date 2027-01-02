<script lang="ts">
    import { apiOrigin } from '@/lib/api';
    import * as schema from '@/lib/generated/platform-api-v1/zod.gen';
    let { base, rows }: { base: string; rows?: ReturnType<typeof schema.zPaymentInvoice.parse>[] } = $props();
</script>

{#if rows}
    <h1>Invoices</h1>

    {#each rows as row}
        <section>
            {row.number} · {new Date(row.created_at).toLocaleDateString()} · {row.status}
            {new Intl.NumberFormat(undefined, { style: 'currency', currency: row.currency }).format(row.total / 100)}

            {#if row.has_pdf}
                <a href={`${apiOrigin}${base}/invoices/${encodeURIComponent(row.id)}/pdf`} target="_blank">PDF</a>
            {/if}

            {#if row.hosted_invoice_url?.startsWith('https://')}
                <a href={row.hosted_invoice_url} target="_blank">View invoice</a>
            {/if}
        </section>
    {/each}
{:else}
    <h1>Invoices</h1>
    <p>An organization owner can view invoices.</p>
{/if}
