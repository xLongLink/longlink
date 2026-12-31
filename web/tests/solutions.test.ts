import { expect, it } from 'vitest';

import { solution } from '@/solutions/catalog';

import { mockFetch } from './http';

const base = 'https://example.com/api/v1/solutions/sales/proxy';

it.each(['../users', 'views/%2e%2e/private.html', 'https://example.com/other', 'api/views/../private'])(
    'rejects manifest pages outside the solution view paths: %s',
    async (page) => {
        const transport = mockFetch(() => Response.json({ views: [{ id: 'sales', title: 'Sales', page }] }));
        try {
            const catalog = solution('sales', 'Sales', base);
            await expect(catalog.manifest(new AbortController().signal)).rejects.toThrow();
            expect(transport).toHaveBeenCalledTimes(1);
        } finally {
            transport.mockRestore();
        }
    }
);

it('rejects form actions outside the current solution before sending credentials', async () => {
    const transport = mockFetch(() => new Response());
    try {
        const catalog = solution('sales', 'Sales', base, true);
        if (!catalog.submit) throw new Error('Expected a writable view');
        for (const action of ['/api/../../me', '//example.com/api/orders', '/api/%2e%2e/me', '/logout']) {
            await expect(catalog.submit({ action, fields: {} }, new AbortController().signal)).rejects.toThrow();
        }
        expect(transport).not.toHaveBeenCalled();
    } finally {
        transport.mockRestore();
    }
});
