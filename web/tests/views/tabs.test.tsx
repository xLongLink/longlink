// @vitest-environment happy-dom
import { noop } from 'es-toolkit';
import { act, useState } from 'react';
import { expect, it, vi } from 'vitest';

import { Tabs } from '@/views';
import { UrlStateContext } from '@/views/capabilities';

import { withMounted } from '../render';

it('restores controlled tabs from navigation without echoing local selections or resetting a new key', async () => {
    const change = vi.fn<(value: string) => void>();
    function Example() {
        const [id, setId] = useState('orders');
        const [search, setSearch] = useState('?orders=history');
        return (
            <UrlStateContext
                value={{
                    search,
                    keys: ['orders', 'returns'],
                    subscribe: () => noop,
                    select: (key, value) => setSearch(value !== null && value !== '' ? `?${key}=${value}` : '')
                }}
            >
                <Tabs
                    id={id}
                    value="history"
                    onValueChange={change}
                    items={[
                        { value: 'active', label: 'Active' },
                        { value: 'history', label: 'History' }
                    ]}
                />
                <button type="button" onClick={() => setId('returns')}>
                    Returns
                </button>
                <button type="button" onClick={() => setSearch('?returns=history')}>
                    Back
                </button>
                <button type="button" onClick={() => setSearch('')}>
                    Forward
                </button>
            </UrlStateContext>
        );
    }
    await withMounted(<Example />, async (output) => {
        const click = async (label: string) => {
            const button = [...output.querySelectorAll('button')].find((item) => item.textContent === label);
            if (!button) throw new Error(`Missing ${label}`);
            await act(async () => button.click());
        };
        await click('Active');
        await click('Returns');
        expect(change).toHaveBeenCalledExactlyOnceWith('active');
        await click('Back');
        await click('Forward');
        expect(change.mock.calls).toEqual([['active'], ['active']]);
    });
});
