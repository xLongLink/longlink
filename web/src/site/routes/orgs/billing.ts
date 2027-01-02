import { read } from '@/lib/api';
import * as schema from '@/lib/generated/platform-api-v1/zod.gen';
import Capacity from '@/site/routes/orgs/Capacity.svelte';
import Cards from '@/site/routes/orgs/Cards.svelte';
import Invoices from '@/site/routes/orgs/Invoices.svelte';
import type { Page } from '@/site/routes/settings';
import { view } from '@/site/view';
export async function billing(
    panel: 'usage' | 'invoices' | 'payment-methods',
    base: string,
    owner: boolean,
    page: Page
) {
    if (panel === 'invoices') {
        const rows = owner ? await read(`${base}/invoices`, schema.zPaymentInvoice.array(), page.signal) : undefined;
        return view(Invoices, { base, rows });
    }
    if (panel === 'payment-methods' && !owner) return view(Cards, { base, page, owner });
    const usage = await read(`${base}/usage`, schema.zOrganizationUsage, page.signal);
    if (panel === 'usage') {
        if (usage.status === 'creating' || usage.database_state === 'waking') {
            const timer = window.setTimeout(() => page.refresh(), 5000);
            page.signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
        }
        return view(Capacity, { base, usage, owner, page });
    }
    const cards = usage.stripe_enabled
        ? await read(`${base}/cards`, schema.zPaymentCard.array(), page.signal)
        : undefined;
    return view(Cards, { base, page, owner, cards });
}
