import { waitForRender } from '@web/tests/render';
import { act } from 'react';
import { expect } from 'vitest';

export const invitation = {
    id: '00000000-0000-4000-8000-000000000003',
    organization: { id: '00000000-0000-4000-8000-000000000004', name: 'Invited team', status: 'running' },
    role: 'read'
};

export async function openInvitation(output: HTMLElement, action: string) {
    await waitForRender(() => expect(output.querySelector('table')?.textContent).toContain('Invited team'));
    const button = [...output.querySelectorAll('button')].find((item) => item.textContent === action);
    if (!button) throw new Error('Expected the invitation action');
    await act(async () => button.click());

    const dialog = document.querySelector('[role="dialog"], [role="alertdialog"]');
    expect(dialog?.textContent).toContain('Invited team');
    const confirm = Array.from(dialog?.querySelectorAll('button') ?? []).find((item) => item.textContent === action);
    if (!confirm) throw new Error('Expected the confirmation action');
    return confirm;
}
