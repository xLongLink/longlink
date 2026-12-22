// @vitest-environment happy-dom
import userEvent from '@testing-library/user-event';
import type { FilterQuery } from '@xlonglink/core/ui';
import { noop } from 'es-toolkit';
import { act, useState } from 'react';
import { expect, it, vi } from 'vitest';

import { Filters } from '@/views';
import { UrlStateContext } from '@/views/capabilities';
import { parseFilterQuery, serializeFilterQuery } from '@/views/filter-url';

import { withMounted } from '../render';

async function addCity(output: HTMLElement) {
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
    return events;
}

function deeplyNested(query: FilterQuery) {
    let nested = query;
    for (let depth = 0; depth < 10; depth += 1)
        nested = { id: `group${depth}`, type: 'group', combinator: 'and', rules: [nested] };
    return JSON.stringify(nested);
}

async function clearFilters(output: HTMLElement, events: ReturnType<typeof userEvent.setup>) {
    const clear = [...output.querySelectorAll('button')].find((button) => button.textContent === 'Clear');
    if (!clear) throw new Error('Missing Clear');
    await act(async () => events.click(clear));
}

it('persists filter edits as a full query and clears only its own URL key', async () => {
    // Arrange
    const selected = vi.fn();
    const subscribe = () => noop;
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
        const events = await addCity(output);
        // Assert
        const params = new URLSearchParams(output.querySelector('output')?.textContent ?? '');
        expect(params.get('section')).toBe('activity');
        const query = parseFilterQuery(params.get('inventory'));
        expect(query?.rules[0]).toMatchObject({ type: 'rule', path: ['city'], operator: '' });
        expect(selected).toHaveBeenCalledWith('inventory', params.get('inventory'));
        await clearFilters(output, events);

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
    const rule = query.rules.at(0);
    if (!rule || rule.type !== 'rule') throw new Error('Missing rule');

    // Act and assert
    expect(parseFilterQuery(serializeFilterQuery(query))).toEqual(query);
    expect(parseFilterQuery('{"type":"group","id":"root","combinator":"xor","rules":[]}')).toBeNull();
    expect(parseFilterQuery(JSON.stringify({ ...query, rules: [rule, rule] }))).toBeNull();
    expect(parseFilterQuery('['.repeat(20_000))).toBeNull();
    for (const value of [new Date(), new Map(), Number.NaN, Infinity, noop, 'x'.repeat(8192)]) {
        expect(serializeFilterQuery({ ...query, rules: [{ ...rule, value }] })).toBeNull();
    }
    expect(parseFilterQuery(deeplyNested(query))).toBeNull();
});

it('restores the new key when a mounted Filters changes IDs with the same URL value', async () => {
    // Arrange
    const changes = vi.fn<() => void>();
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
                value={{ search: '', keys: ['inventory', 'shipping'], subscribe: () => noop, select: noop }}
            >
                <Filters
                    id={id}
                    fields={[{ id: 'city', label: 'City' }]}
                    defaultQuery={query}
                    onQueryChange={changes}
                    showClear
                />
                <button type="button" onClick={() => setId('shipping')}>
                    Shipping filters
                </button>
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
        expect(output.querySelector<HTMLElement>('[data-slot="filters"]')?.dataset.empty).toBe('true');
        await act(async () => user.click(switchKey));

        // Assert
        expect(changes).toHaveBeenLastCalledWith(query, { reason: 'restore', rule: null, field: null });
        expect(output.querySelector('[data-slot="filters"]')?.textContent).toContain('Rome');
    });
});
