// @vitest-environment happy-dom
import userEvent from '@testing-library/user-event';
import * as React from 'react';
import { Route, Routes, useParams } from 'react-router';
import { expect, it } from 'vitest';

import { compileView } from '@/views/compiler';

import itemsSource from '../../../../sdk/python/longlink/.static/new/src/views/items.jsx?raw';
import detailSource from '../../../../sdk/python/longlink/.static/new/src/views/items/[id].jsx?raw';
import { withMounted } from '../../render';

const Items = await compileView(itemsSource);
const Item = await compileView(detailSource);

function ItemRoute() {
    const { id } = useParams();
    return <Item params={{ id: id ?? '' }} />;
}

function expectDetails(output: HTMLElement) {
    for (const [label, value] of [
        ['Category', 'Lighting'],
        ['Status', 'In use'],
        ['Location', 'Meeting room'],
        ['Item ID', 'desk-lamp']
    ]) {
        const detail = [...output.querySelectorAll('[data-slot="text"]')].find((text) => text.textContent === label);
        expect(detail?.closest('[role="tabpanel"]')).toBeNull();
        expect(detail?.nextElementSibling?.textContent).toBe(value);
    }
}

async function switchSections(output: HTMLElement, user: ReturnType<typeof userEvent.setup>) {
    for (const [section, content] of [
        ['Activity', 'Assigned to the meeting room on 28 November 2026.'],
        ['Overview', 'A dimmable desk lamp with an adjustable arm for focused work.']
    ]) {
        const tab = [...output.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(
            (candidate) => candidate.textContent === section
        );
        if (!tab) throw new Error(`Expected the ${section} tab`);

        // Act
        await React.act(async () => user.click(tab));

        // Assert
        expect(tab.getAttribute('aria-selected')).toBe('true');
        expect(output.querySelector('[role="tabpanel"]')?.textContent).toBe(content);
        expectDetails(output);
    }
}

async function visitItem(output: HTMLElement, user: ReturnType<typeof userEvent.setup>) {
    const item = [...output.querySelectorAll('a')].find((link) => link.textContent === 'Desk lamp');
    if (!item) throw new Error('Expected an item detail link');

    // Act
    await React.act(async () => user.click(item));

    // Assert
    expect(output.querySelector('h1')?.textContent).toBe('Desk lamp');
    expect(output.querySelector('[role="tabpanel"]')?.textContent).toContain('A dimmable desk lamp');
}

it('opens an item from the shipped list, switches detail sections, and returns to the list', async () => {
    // Arrange
    const user = userEvent.setup();

    await withMounted(
        <React.Suspense>
            <Routes>
                <Route path="/items" element={<Items params={{}} />} />
                <Route path="/items/:id" element={<ItemRoute />} />
            </Routes>
        </React.Suspense>,
        async (output) => {
            await visitItem(output, user);

            await switchSections(output, user);

            const back = output.querySelector('a');
            if (!back) throw new Error('Expected the items link');
            await React.act(async () => user.click(back));
            expect(output.querySelector('h1')?.textContent).toBe('Items');
            expect(output.querySelector('a[href="/items/desk-lamp"]')?.textContent).toBe('Desk lamp');
        },
        { path: '/items' }
    );
});
