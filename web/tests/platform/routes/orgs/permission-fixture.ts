import type userEvent from '@testing-library/user-event';
import { act } from 'react';
import { expect } from 'vitest';

import { mockFetch } from '../../../http';
import { referencedElement, waitForRender } from '../../../render';

export const revision = '00000000-0000-4000-8000-000000000001';
export const members = [
    { id: '00000000-0000-4000-8000-000000000002', name: 'Alex' },
    { id: '00000000-0000-4000-8000-000000000003', name: 'Blair' },
    { id: '00000000-0000-4000-8000-000000000004', name: 'Casey' }
];
type Member = (typeof members)[number];

export function permissionRequests(
    assignment: (request: Request, member: Member) => Promise<Response> | Response,
    people = members.slice(0, 1)
) {
    return mockFetch((request, path) => {
        if (request.method === 'GET' && path === '/api/v1/solutions/orders/permissions') {
            return Response.json({ roles: ['read', 'write'], revision_id: revision });
        }

        if (request.method === 'GET' && path === '/api/v1/organizations/acme/members') {
            return Response.json(
                people.map(({ id, name }) => ({
                    user: { id, name, email: `${name.toLowerCase()}@example.com`, avatar: '' },
                    role: 'read'
                }))
            );
        }

        const member = people.find(({ id }) => path === `/api/v1/solutions/orders/members/${id}/access`);
        if (!member) throw new Error(`Unexpected request: ${request.method} ${path}`);
        return assignment(request, member);
    });
}

export async function roleControls(savedRole: string | null) {
    const dialog = document.querySelector('[role="dialog"]');
    if (!dialog) throw new Error('Expected permissions dialog');
    await waitForRender(() =>
        expect(dialog.querySelector('[aria-label="Role for Alex"]')?.textContent).toBe(savedRole ?? 'No access')
    );
    const trigger = dialog.querySelector<HTMLButtonElement>(
        'button[aria-label="Role for Alex"][aria-haspopup="listbox"]'
    );
    const save = [...dialog.querySelectorAll('button')].find((button) => button.textContent === 'Save');
    if (!trigger || !save) throw new Error('Expected permissions controls');
    return { dialog, trigger, save };
}

export async function chooseRole(user: ReturnType<typeof userEvent.setup>, trigger: HTMLButtonElement, role: string) {
    await act(async () => user.click(trigger));
    const list = referencedElement(trigger.getAttribute('aria-controls'));
    const option = [...(list?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])].find(
        (item) => item.textContent === role
    );
    if (!option) throw new Error(`Expected role option ${role}`);
    await act(async () => user.click(option));
}
