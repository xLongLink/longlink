// @vitest-environment happy-dom
import { act, useState } from 'react';
import { withMounted } from '../../render';
import { expect, it, vi } from 'vite-plus/test';
import userEvent from '@testing-library/user-event';
import { Filters } from '@xlonglink/core/views/display/filters';
import type { FilterQuery } from '@xlonglink/core/reui/filters/filters-types';
import { UrlStateContext } from '@xlonglink/core/views/lib/view-capabilities';
import { parseFilterQuery, serializeFilterQuery } from '@xlonglink/core/views/lib/filter-url';

it('adds the searched nested field rather than a field with the same id in another branch', async () => {
    // Arrange
    const changes: Parameters<NonNullable<Parameters<typeof Filters>[0]['onQueryChange']>>[] = [];
    const fields = [
        { id: 'shipping', label: 'Shipping', fields: [{ id: 'city', label: 'Shipping city' }] },
        {
            id: 'billing',
            label: 'Billing',
            fields: [
                {
                    id: 'address',
                    label: 'Address',
                    fields: [{ id: 'city', label: 'Invoice city', keywords: ['invoicing'] }]
                }
            ]
        }
    ];

    await withMounted(
        <Filters fields={fields} onQueryChange={(...change) => changes.push(change)} />,
        async (output) => {
            const events = userEvent.setup();
            const add = Array.from(output.querySelectorAll('button')).find(
                (button) => button.textContent === 'Add filter'
            );
            if (!add) throw new Error('Missing Add filter button');

            // Act
            await act(async () => events.click(add));
            const search = document.querySelector<HTMLInputElement>('input[placeholder="Search attributes..."]');
            if (!search) throw new Error('Missing field search');

            await act(async () => events.type(search, 'invoicing'));
            const result = Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find((option) =>
                option.textContent?.includes('Invoice city')
            );
            if (!result) throw new Error('Missing nested search result');

            await act(async () => events.click(result));

            // Assert
            expect(changes).toHaveLength(1);
            const change = changes[0];
            if (!change) throw new Error('Missing filter change');

            const [query, details] = change;
            expect(query.rules).toHaveLength(1);
            const rule = query.rules[0];
            if (!rule || rule.type !== 'rule') throw new Error('Missing added filter rule');

            expect(rule.path).toEqual(['billing', 'address', 'city']);
            expect(details.reason).toBe('add');
            expect(details.field?.label).toBe('Invoice city');
            expect(output.textContent).toContain('Invoice city');
            expect(output.textContent).not.toContain('Shipping city');
        }
    );
});

it('persists filter edits as a full query and clears only its own URL key', async () => {
    // Arrange
    const selected = vi.fn();
    const subscribe = () => () => {};
    function Example() {
        const [search, setSearch] = useState('section=activity');
        return (
            <UrlStateContext
                value={{
                    search,
                    keys: ['inventory'],
                    subscribe,
                    select: (key, value) => {
                        selected(key, value);
                        const next = new URLSearchParams(search);
                        if (value === null) next.delete(key);
                        else next.set(key, value);
                        setSearch(next.toString());
                    }
                }}
            >
                <Filters id="inventory" fields={[{ id: 'city', label: 'City' }]} showClear />
                <output>{search}</output>
            </UrlStateContext>
        );
    }
    await withMounted(<Example />, async (output) => {
        const events = userEvent.setup();
        const add = [...output.querySelectorAll('button')].find((button) => button.textContent === 'Add filter');
        if (!add) throw new Error('Missing Add filter');

        // Act
        await act(async () => events.click(add));
        const city = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((option) =>
            option.textContent?.includes('City')
        );
        if (!city) throw new Error('Missing City field');
        await act(async () => events.click(city));

        // Assert
        const params = new URLSearchParams(output.querySelector('output')?.textContent ?? '');
        expect(params.get('section')).toBe('activity');
        const query = parseFilterQuery(params.get('inventory'));
        expect(query?.rules[0]).toMatchObject({ type: 'rule', path: ['city'], operator: '' });
        expect(selected).toHaveBeenCalledWith('inventory', params.get('inventory'));
        const clear = [...output.querySelectorAll('button')].find((button) => button.textContent === 'Clear');
        if (!clear) throw new Error('Missing Clear');
        await act(async () => events.click(clear));
        expect(selected).toHaveBeenLastCalledWith('inventory', null);
        expect(output.querySelector('output')?.textContent).toBe('section=activity');
    });
});

it('rejects unsafe or oversized URL queries without changing valid nested semantics', () => {
    // Arrange
    const query: FilterQuery = {
        id: 'root',
        type: 'group',
        combinator: 'or',
        rules: [
            {
                id: 'rule',
                type: 'rule',
                path: ['city'],
                operator: 'custom',
                value: { options: ['Rome', 3, false] },
                negated: true
            },
            { id: 'nested', type: 'group', combinator: 'and', rules: [] }
        ]
    };
    const rule = query.rules[0];
    if (!rule || rule.type !== 'rule') throw new Error('Missing rule');

    // Act and assert
    expect(parseFilterQuery(serializeFilterQuery(query))).toEqual(query);
    expect(parseFilterQuery('{"type":"group","id":"root","combinator":"xor","rules":[]}')).toBeNull();
    expect(parseFilterQuery(JSON.stringify({ ...query, rules: [rule, rule] }))).toBeNull();
    expect(parseFilterQuery('['.repeat(20_000))).toBeNull();
    for (const value of [new Date(), new Map(), NaN, Infinity, () => {}, 'x'.repeat(8192)]) {
        expect(serializeFilterQuery({ ...query, rules: [{ ...rule, value }] })).toBeNull();
    }
    let nested = query;
    for (let depth = 0; depth < 10; depth++)
        nested = { id: `group${depth}`, type: 'group', combinator: 'and', rules: [nested] };
    expect(parseFilterQuery(JSON.stringify(nested))).toBeNull();
});

it('restores the new key when a mounted Filters changes IDs with the same URL value', async () => {
    // Arrange
    const changes = vi.fn();
    const query: FilterQuery = {
        id: 'root',
        type: 'group',
        combinator: 'and',
        rules: [{ id: 'city', type: 'rule', path: ['city'], operator: 'contains', value: 'Rome' }]
    };
    function Example() {
        const [id, setId] = useState('inventory');
        return (
            <UrlStateContext
                value={{ search: '', keys: ['inventory', 'shipping'], subscribe: () => () => {}, select: () => {} }}
            >
                <Filters
                    id={id}
                    fields={[{ id: 'city', label: 'City' }]}
                    defaultQuery={query}
                    onQueryChange={changes}
                    showClear
                />
                <button onClick={() => setId('shipping')}>Shipping filters</button>
            </UrlStateContext>
        );
    }
    await withMounted(<Example />, async (output) => {
        const user = userEvent.setup();
        const clear = [...output.querySelectorAll('button')].find((button) => button.textContent === 'Clear');
        const switchKey = [...output.querySelectorAll('button')].find(
            (button) => button.textContent === 'Shipping filters'
        );
        if (!clear || !switchKey) throw new Error('Missing filter controls');

        // Act
        await act(async () => user.click(clear));
        expect(output.querySelector('[data-slot="filters"]')?.getAttribute('data-empty')).toBe('true');
        await act(async () => user.click(switchKey));

        // Assert
        expect(changes).toHaveBeenLastCalledWith(query, { reason: 'restore', rule: null, field: null });
        expect(output.querySelector('[data-slot="filters"]')?.textContent).toContain('Rome');
    });
});
