import { html } from 'lit';
import { until } from 'lit/directives/until.js';

import { api, apiOrigin, read } from '@/lib/api';
import * as schema from '@/lib/generated/platform-api-v1/zod.gen';
import { action, form } from '@/platform/forms';
import { type OrganizationUsage, sections } from '@/platform/routes/orgs/capacity';
import type { Page } from '@/platform/routes/settings';

async function measurement(path: string, { signal, refresh }: Page) {
    try {
        const usage = await read(path, schema.zOrganizationByteUsage, signal);
        return html`<p>${(usage.space_used / 1024 ** 3).toFixed(3)} / ${usage.quota_bytes / 1024 ** 3} GiB used</p>`;
    } catch {
        return html`<button @click=${refresh}>Usage unavailable. Retry</button>`;
    }
}

function capacity(base: string, usage: OrganizationUsage, owner: boolean, page: Page) {
    if (usage.status === 'creating' || usage.database_state === 'waking') {
        const timer = window.setTimeout(() => page.refresh(), 5000);
        page.signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
    }
    return html`<h1>Usage</h1>
        <a href="/pricing/" target="_blank">See prices</a>
        ${usage.status === 'creating' ? html`<p role="status">Applying capacity changes…</p>` : null}
        ${usage.status === 'failed' ? html`<p role="alert">Capacity update failed.</p>` : null}
        ${Object.entries(sections).map(([key, { title, fields }]) => {
            const editable = owner && usage.status !== 'creating' && (key === 'database' || usage.has_payment_method);
            const sleeping = key === 'database' && usage.database_state !== 'available';
            return html`<section>
                <h2>${title}</h2>
                ${fields.map(({ label, field, scale, unit }) => html`<p>${label}: ${usage[field] / scale} ${unit}</p>`)}
                ${sleeping ? html`<p>Database ${usage.database_state}</p>` : key === 'compute' ? null : until(measurement(`${base}/${key}`, page), 'Loading usage…')}
                ${
                    editable
                        ? html`<details>
                              <summary>Edit capacity</summary>
                              ${form(
                                  html`${fields.map(
                                      ({ field, label, unit, scale, step, minimum }) =>
                                          html`<label
                                              >${label} (${unit})
                                              <input
                                                  type="number"
                                                  name=${field}
                                                  required
                                                  min=${minimum}
                                                  step=${step}
                                                  value=${Math.max(minimum, Math.ceil(usage[field] / scale / step) * step)}
                                          /></label>`
                                  )}`,
                                  async (data) => {
                                      const allocation = { ...usage };
                                      for (const { field, scale } of fields)
                                          allocation[field] = Number(data.get(field)) * scale;
                                      const update = schema.zOrganizationUsageUpdate.parse(allocation);
                                      if (!confirm(`Save ${title.toLowerCase()} capacity? This may change your bill.`))
                                          return;
                                      await api(`${base}/usage`, 'PATCH', update);
                                      await page.refresh();
                                  },
                                  'Save capacity'
                              )}
                          </details>`
                        : null
                }
            </section>`;
        })}`;
}

export async function billing(
    panel: 'usage' | 'invoices' | 'payment-methods',
    base: string,
    owner: boolean,
    page: Page
) {
    if (panel === 'invoices') {
        if (!owner)
            return html`<h1>Invoices</h1>
                <p>An organization owner can view invoices.</p>`;
        const rows = await read(`${base}/invoices`, schema.zPaymentInvoice.array(), page.signal);
        return html`<h1>Invoices</h1>
            ${rows.map(
                (row) =>
                    html`<section>
                        ${row.number} · ${new Date(row.created_at).toLocaleDateString()} · ${row.status}
                        ${new Intl.NumberFormat(undefined, { style: 'currency', currency: row.currency }).format(row.total / 100)}
                        ${row.has_pdf ? html`<a href=${`${apiOrigin}${base}/invoices/${encodeURIComponent(row.id)}/pdf`} target="_blank">PDF</a>` : null}
                        ${row.hosted_invoice_url?.startsWith('https://') ? html`<a href=${row.hosted_invoice_url} target="_blank">View invoice</a>` : null}
                    </section>`
            )}`;
    }
    if (panel === 'payment-methods' && !owner)
        return html`<h1>Payment methods</h1>
            <p>An organization owner can view and register cards.</p>`;
    const usage = await read(`${base}/usage`, schema.zOrganizationUsage, page.signal);
    if (panel === 'usage') return capacity(base, usage, owner, page);
    if (!usage.stripe_enabled)
        return html`<h1>Payment methods</h1>
            <p>Card registration is disabled.</p>`;
    const cards = await read(`${base}/cards`, schema.zPaymentCard.array(), page.signal);
    return html`<h1>Payment methods</h1>
        ${action('Add card', async () => {
            const response = await api(`${base}/cards/checkout`, 'POST', undefined, page.signal);
            location.assign(schema.zPaymentRedirect.parse(await response.json()).url);
        })}
        ${cards.map((card) => html`<section>${card.brand} •••• ${card.last4} · ${card.exp_month}/${card.exp_year} ${card.is_default ? 'Default' : ''}</section>`)}`;
}
