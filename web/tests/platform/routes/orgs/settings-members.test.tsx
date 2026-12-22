// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import { act } from 'react';
import { expect, it, vi } from 'vitest';

import { referencedElement } from '../../../render';
import { membership, user } from '../../render';
import {
    base,
    members,
    type OrganizationMemberAccessResponse,
    type UserOrganizationMembership,
    withOrganizationSettings
} from './settings-fixture';

/** Chooses a member action through its row menu rather than invoking callbacks directly. */
async function chooseMemberAction(output: HTMLElement, name: string, label: string) {
    const row = [...output.querySelectorAll('tbody tr')].find((candidate) => candidate.textContent?.includes(name));
    const menu = row?.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]');

    if (!menu) throw new Error(`Expected actions for ${name}`);

    await act(async () => menu.click());

    const popup = referencedElement(menu.getAttribute('aria-controls'));

    if (!popup) throw new Error(`Expected the open menu for ${name}`);

    const action = [...popup.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((item) =>
        item.textContent?.includes(label)
    );

    if (!action) throw new Error(`Expected member action ${label}`);

    await act(async () => action.click());
}

async function confirmChange() {
    const confirm = [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(
        (button) => button.textContent === 'Confirm'
    );

    if (!confirm) throw new Error('Expected the role-change confirmation');

    await act(async () => confirm.click());
}

function demotion() {
    const access = { ...membership, role: 'admin' } satisfies UserOrganizationMembership;
    const updatedAccess = { ...membership, role: 'read' } satisfies UserOrganizationMembership;

    const accessMembers = [
        { user, role: 'admin' },
        members[1],
        { ...members[2], role: 'owner' }
    ] satisfies OrganizationMemberAccessResponse[];

    const requests: string[] = [];

    async function changeRole(request: Request) {
        expect(await request.json()).toEqual({ role: 'read' });

        return new Response(null, { status: 204 });
    }
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        const path = new URL(request.url).pathname;
        requests.push(`${request.method} ${path}`);

        if (request.method === 'PATCH' && path === `${base}/members/${user.id}`) {
            return await changeRole(request);
        }

        if (request.method === 'GET' && path === `${base}/members`) {
            return Response.json([{ user, role: 'read' }, ...accessMembers.slice(1)]);
        }

        if (request.method === 'GET' && path === base) return Response.json(updatedAccess);

        if (request.method === 'GET' && path === '/api/v1/me/organizations') return Response.json([updatedAccess]);

        throw new Error(`Unexpected request: ${request.method} ${path}`);
    });
    return {
        access,
        accessMembers,
        requests,
        [Symbol.dispose]() {
            transport.mockRestore();
        }
    };
}

it('refreshes current membership and account permissions after self-demotion', async () => {
    // Arrange
    using session = demotion();
    const { access, accessMembers, requests } = session;
    await withOrganizationSettings({ access, memberRows: accessMembers }, async (output) => {
        expect(output.querySelector('table button[aria-haspopup="menu"]')).not.toBeNull();
        expect(output.querySelector('output[aria-label="Account organization role"]')?.textContent).toBe('admin');

        // Act
        await chooseMemberAction(output, user.name, 'Set as Read');

        await confirmChange();
        // Assert
        await vi.waitFor(() =>
            expect(output.querySelector('output[aria-label="Account organization role"]')?.textContent).toBe('read')
        );
        await vi.waitFor(() => expect(output.querySelector('table button[aria-haspopup="menu"]')).toBeNull());
        await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull());
        expect(requests).toEqual(
            expect.arrayContaining([
                `PATCH ${base}/members/${user.id}`,
                `GET ${base}/members`,
                `GET ${base}`,
                'GET /api/v1/me/organizations'
            ])
        );
    });
});

async function replaceConfirmation(output: HTMLElement) {
    const cancel = [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(
        (button) => button.textContent === 'Cancel'
    );

    if (!cancel) throw new Error('Expected the pending action to remain dismissible');

    await act(async () => cancel.click());
    await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull());
    await chooseMemberAction(output, 'Noah', 'Set as Read');
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Change Noah to read?');
}

async function checkReplacement(output: HTMLElement, requests: string[]) {
    // Assert
    await vi.waitFor(() => expect(requests).toContain(`GET ${base}/members`));
    await vi.waitFor(() =>
        expect(
            [...output.querySelectorAll('tbody tr')].find((row) => row.textContent?.includes('Mina'))?.textContent
        ).toContain('write')
    );

    const replacement = document.querySelector('[role="dialog"]');
    expect(replacement).not.toBeNull();
    expect(replacement?.textContent).toContain('Change Noah to read?');
    expect(requests).not.toContain(`PATCH ${base}/members/${members[2].user.id}`);
    expect(requests).not.toContain(`GET ${base}`);
    expect(requests).not.toContain('GET /api/v1/me/organizations');
}

it('keeps a replacement member confirmation open when an older action completes', async () => {
    // Arrange
    const requests: string[] = [];

    const { promise: pendingChange, resolve: finishChange } = Promise.withResolvers<Response>();

    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        const path = new URL(request.url).pathname;
        requests.push(`${request.method} ${path}`);

        if (request.method === 'PATCH' && path === `${base}/members/${members[1].user.id}`) return pendingChange;

        if (request.method === 'GET' && path === `${base}/members`) {
            return Response.json([members[0], { ...members[1], role: 'write' }, members[2]]);
        }

        throw new Error(`Unexpected request: ${request.method} ${path}`);
    });

    try {
        await withOrganizationSettings({ access: membership, memberRows: members }, async (output) => {
            // Act
            await chooseMemberAction(output, 'Mina', 'Set as Write');

            await confirmChange();
            await vi.waitFor(() => expect(requests).toContain(`PATCH ${base}/members/${members[1].user.id}`));

            await replaceConfirmation(output);
            await act(async () => finishChange(new Response(null, { status: 204 })));

            await checkReplacement(output, requests);
        });
    } finally {
        finishChange(new Response(null, { status: 204 }));
        transport.mockRestore();
    }
});

async function removeSelf(output: HTMLElement) {
    await chooseMemberAction(output, user.name, 'Remove member');

    const confirm = [...document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')].find(
        (button) => button.textContent === 'Remove member'
    );

    if (!confirm) throw new Error('Expected the self-removal confirmation');

    await act(async () => confirm.click());
}

it.each(['admin', 'owner'] as const)('leaves revoked organization access after self-removal as %s', async (role) => {
    // Arrange
    const access = { ...membership, role };

    const accessMembers = [
        { user, role },
        members[1],
        { ...members[2], role: 'owner' }
    ] satisfies OrganizationMemberAccessResponse[];

    const requests: string[] = [];

    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        const path = new URL(request.url).pathname;
        requests.push(`${request.method} ${path}`);

        if (request.method === 'DELETE' && path === `${base}/members/${user.id}`) {
            return new Response(null, { status: 204 });
        }

        if (request.method === 'GET' && path === '/api/v1/me/organizations') return Response.json([]);

        throw new Error(`Unexpected request after access revocation: ${request.method} ${path}`);
    });

    try {
        await withOrganizationSettings({ access, memberRows: accessMembers }, async (output, client) => {
            // Act
            await removeSelf(output);
            // Assert
            await vi.waitFor(() => expect(output.querySelector('h1')?.textContent).toBe('Organizations overview'));
            await vi.waitFor(() =>
                expect(output.querySelector('output[aria-label="Account organization role"]')?.textContent).toBe('')
            );
            expect(client.getQueryData(['api', base])).toBeUndefined();
            expect(output.querySelector('table')).toBeNull();
            expect(document.querySelector('[role="alertdialog"]')).toBeNull();
            expect(requests).toEqual([`DELETE ${base}/members/${user.id}`, 'GET /api/v1/me/organizations']);
        });
    } finally {
        transport.mockRestore();
    }
});
