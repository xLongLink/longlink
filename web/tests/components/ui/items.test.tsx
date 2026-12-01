// @vitest-environment happy-dom
import * as React from 'react';
import { it, expect } from 'vitest';
import { withMounted } from '../../render';
import { compileView } from '@/views/compiler';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useParams } from 'react-router';
import itemsSource from '../../../../sdk/longlink/.static/new/src/views/items.jsx?raw';
import detailSource from '../../../../sdk/longlink/.static/new/src/views/items/[id].jsx?raw';

const Items = compileView(itemsSource);
const Item = compileView(detailSource);

function ItemRoute() {
    const { id } = useParams();
    return <Item params={{ id: id ?? '' }} />;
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
            const item = [...output.querySelectorAll('a')].find((link) => link.textContent === 'Desk lamp');
            if (!item) throw new Error('Expected an item detail link');

            // Act
            await React.act(async () => user.click(item));

            // Assert
            expect(output.querySelector('h1')?.textContent).toBe('Desk lamp');
            expect(output.querySelector('[role="tabpanel"]')?.textContent).toContain('A dimmable desk lamp');

            const details = [...output.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(
                (tab) => tab.textContent === 'Details'
            );
            if (!details) throw new Error('Expected the details tab');
            await React.act(async () => user.click(details));
            expect(details.getAttribute('aria-selected')).toBe('true');
            expect(output.querySelector('[role="tabpanel"]')?.textContent).toContain('Location: Meeting room');

            const back = output.querySelector('a');
            if (!back) throw new Error('Expected the items link');
            await React.act(async () => user.click(back));
            expect(output.querySelector('h1')?.textContent).toBe('Items');
            expect(output.querySelector('a[href="/items/desk-lamp"]')?.textContent).toBe('Desk lamp');
        },
        '/items'
    );
});
