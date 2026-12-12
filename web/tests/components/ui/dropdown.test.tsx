// @vitest-environment happy-dom
import { act, useState } from 'react';
import { withMounted } from '../../render';
import { it, expect, vi } from 'vite-plus/test';
import userEvent from '@testing-library/user-event';
import { Button, Dropdown } from '@/components/longlink';

it('activates a grouped action by keyboard and restores focus without submitting the form', async () => {
    // Arrange
    const user = userEvent.setup();
    const events: string[] = [];
    await withMounted(
        <form
            onSubmit={(event) => {
                event.preventDefault();
                events.push('submit');
            }}
        >
            <Dropdown
                trigger="Actions"
                items={[
                    {
                        type: 'group',
                        label: 'Order',
                        items: [
                            {
                                label: 'Delete',
                                disabled: true,
                                variant: 'destructive',
                                onClick: () => events.push('delete')
                            },
                            { label: 'Edit', shortcut: 'E', onClick: () => events.push('edit') }
                        ]
                    }
                ]}
            />
        </form>,
        async (output) => {
            const trigger = output.querySelector('button');
            if (!trigger) throw new Error('Expected an actions button');
            // Act
            trigger.focus();
            await act(async () => user.keyboard('{ArrowDown}'));
            const disabled = document.querySelector<HTMLElement>('[role="menuitem"][aria-disabled="true"]');
            if (!disabled) throw new Error('Expected a disabled action');
            await act(async () => user.click(disabled));
            expect(events).toEqual([]);
            await act(async () => user.keyboard('e'));
            await act(async () => user.keyboard('{Enter}'));
            // Assert
            expect(events).toEqual(['edit']);
            await vi.waitFor(() => expect(document.activeElement).toBe(trigger));
            expect(trigger.getAttribute('aria-expanded')).toBe('false');
        }
    );
});

it('toggles a checkbox without closing and selects a nested radio option', async () => {
    // Arrange
    const user = userEvent.setup();
    function Settings() {
        const [numbers, setNumbers] = useState(false);
        const [density, setDensity] = useState('normal');
        return (
            <>
                <Dropdown
                    trigger={<Button>Settings</Button>}
                    items={[
                        { type: 'checkbox', label: 'Numbers', checked: numbers, onCheckedChange: setNumbers },
                        { type: 'separator' },
                        {
                            type: 'submenu',
                            label: 'Density',
                            items: [
                                {
                                    type: 'radio',
                                    label: 'Density',
                                    value: density,
                                    onValueChange: setDensity,
                                    options: [
                                        { value: 'normal', label: 'Normal' },
                                        { value: 'compact', label: 'Compact' }
                                    ]
                                }
                            ]
                        }
                    ]}
                />
                <output>
                    {numbers ? 'Numbered' : 'Plain'} {density}
                </output>
            </>
        );
    }
    await withMounted(<Settings />, async (output) => {
        const trigger = output.querySelector('button');
        if (!trigger) throw new Error('Expected a settings button');
        // Act
        await act(async () => user.click(trigger));
        const checkbox = document.querySelector<HTMLElement>('[role="menuitemcheckbox"]');
        if (!checkbox) throw new Error('Missing checkbox');
        await act(async () => user.click(checkbox));
        // Assert
        expect(checkbox.getAttribute('aria-checked')).toBe('true');
        expect(trigger.getAttribute('aria-expanded')).toBe('true');
        // Act
        const submenu = document.querySelector<HTMLElement>('[role="menuitem"][aria-haspopup="menu"]');
        if (!submenu) throw new Error('Missing submenu');
        await act(async () => {
            submenu.focus();
            await user.keyboard('{ArrowRight}');
        });
        const compact = [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')].find(
            (item) => item.textContent === 'Compact'
        );
        if (!compact) throw new Error('Missing compact option');
        await act(async () => user.click(compact));
        // Assert
        expect(output.querySelector('output')?.textContent).toBe('Numbered compact');
    });
});
