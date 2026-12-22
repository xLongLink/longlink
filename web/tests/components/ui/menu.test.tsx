import userEvent from '@testing-library/user-event';
// @vitest-environment happy-dom
import { act, useState } from 'react';
import { expect, it } from 'vitest';

import { MenuNavigationContext } from '@/views/capabilities';
import { compileView } from '@/views/compiler';

import settingsSource from '../../../../sdk/python/longlink/.static/new/src/views/settings.jsx?raw';
import { withMounted } from '../../render';

async function editCompany(output: HTMLElement, user: ReturnType<typeof userEvent.setup>) {
    const company = output.querySelector<HTMLInputElement>('#company-name');
    const currency = output.querySelector<HTMLElement>('#default-currency');
    const approvals = output.querySelector<HTMLAnchorElement>('a[href="#approvals"]');
    if (!company || !currency || !approvals) throw new Error('Expected settings controls and navigation');

    // Act
    await act(async () => {
        await user.clear(company);
        await user.type(company, 'Updated company');
        await user.click(currency);
    });
    const euro = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
        (option) => option.textContent === 'EUR'
    );
    if (!euro) throw new Error('Expected the EUR option');
    await act(async () => {
        await user.click(euro);
        await user.click(approvals);
    });
}

it('retains settings drafts across menu navigation and shares currency with approvals', async () => {
    // Arrange
    const Settings = await compileView(settingsSource);
    const user = userEvent.setup();
    function Example() {
        const [hash, setHash] = useState('');
        return (
            <MenuNavigationContext value={{ hash, select: (id) => setHash(`#${id}`) }}>
                <Settings params={{}} />
            </MenuNavigationContext>
        );
    }

    await withMounted(<Example />, async (output) => {
        await editCompany(output, user);

        // Assert
        expect(output.querySelector('label[for="approval-threshold"]')?.textContent).toBe('Approval threshold (EUR)');
        const general = output.querySelector<HTMLAnchorElement>('a[href="#general"]');
        if (!general) throw new Error('Expected general settings navigation');
        await act(async () => user.click(general));
        expect(output.querySelector<HTMLInputElement>('#company-name')?.value).toBe('Updated company');
        expect(output.querySelector('#default-currency')?.textContent).toBe('EUR');
    });
});
