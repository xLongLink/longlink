// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import { QueryClient } from '@tanstack/react-query';
import { membership, TestAccountProvider, user } from '@web/tests/platform/render';
import { withOrganizationSettings } from '@web/tests/platform/routes/orgs/settings-fixture';
import { referencedElement, renderStatic, waitForRender, withMounted } from '@web/tests/render';
import { act } from 'react';
import { Outlet, Route, Routes } from 'react-router';
import { expect, it } from 'vitest';

import { ApiErrorContext } from '@/lib/errors';
import type { OrganizationContext } from '@/platform/layouts/organization-access';
import OrganizationSettings from '@/platform/routes/orgs/settings';

const base = `/api/v1/organizations/${membership.organization.id}`;

const path = `/orgs/${membership.organization.id}/settings`;

const caller = { ...user, name: 'Caller', email: 'caller@example.com' };

const owner = {
    id: '00000000-0000-4000-8000-000000000003',
    name: 'Organization owner',
    email: 'owner@example.com',
    avatar: ''
};

/** Supplies the resolved caller identity without mounting unrelated organization queries. */
function settingsFor(role: OrganizationContext['role']) {
    const access = { ...membership, role } satisfies OrganizationContext;

    return (
        <ApiErrorContext
            value={(error) => {
                throw error;
            }}
        >
            <TestAccountProvider account={caller}>
                <Routes>
                    <Route element={<Outlet context={access} />}>
                        <Route path="/orgs/:organization/settings" element={<OrganizationSettings />} />
                    </Route>
                </Routes>
            </TestAccountProvider>
        </ApiErrorContext>
    );
}

/** Finds the rendered actions for an existing member, never a missing row. */
function memberActions(output: HTMLElement, email: string) {
    // Find the member before inspecting its actions.
    const row = [...output.querySelectorAll('tbody tr')].find((candidate) => candidate.textContent?.includes(email));

    if (!row) throw new Error(`Expected member ${email}`);

    return row.querySelector('button[aria-haspopup="menu"]');
}

it('reserves organization deletion for owners and asks them to confirm the organization by name', async () => {
    const admin = renderStatic(settingsFor('admin'), `${path}#general`);
    expect(admin.textContent).toContain('General');
    expect(admin.textContent).not.toContain('Delete this organization');

    await withMounted(
        settingsFor('owner'),
        async (output) => {
            const button = [...output.querySelectorAll('button')].find((item) => item.textContent === 'Delete');
            if (!button) throw new Error('Expected the organization delete button');

            await act(async () => button.click());

            expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain(membership.organization.name);
        },
        { path: `${path}#general` }
    );
});

it('hides owner actions from admins while keeping actions for nonowners', () => {
    // Arrange
    const reader = {
        ...owner,
        id: '00000000-0000-4000-8000-000000000004',
        name: 'Reader',
        email: 'reader@example.com'
    };

    const writer = {
        ...owner,
        id: '00000000-0000-4000-8000-000000000005',
        name: 'Writer',
        email: 'writer@example.com'
    };

    const maintainer = {
        ...owner,
        id: '00000000-0000-4000-8000-000000000006',
        name: 'Maintainer',
        email: 'maintainer@example.com'
    };

    // Act
    const output = renderStatic(settingsFor('admin'), `${path}#members`, [
        [
            `${base}/members`,
            [
                { user: caller, role: 'admin' },
                { user: owner, role: 'owner' },
                { user: reader, role: 'read' },
                { user: writer, role: 'write' },
                { user: maintainer, role: 'maintain' }
            ]
        ]
    ]);

    // Assert
    expect(memberActions(output, owner.email)).toBeNull();
    expect(memberActions(output, caller.email)).not.toBeNull();
    expect(memberActions(output, reader.email)).not.toBeNull();
    expect(memberActions(output, writer.email)).not.toBeNull();
    expect(memberActions(output, maintainer.email)).not.toBeNull();
});

it.each([
    { target: 'the sole owner', rows: [{ user: caller, role: 'owner' }], email: caller.email },
    {
        target: 'another owner',
        rows: [
            { user: caller, role: 'owner' },
            { user: owner, role: 'owner' }
        ],
        email: owner.email
    }
])('keeps owner actions available to an owner targeting $target', ({ rows, email }) => {
    // Act
    const output = renderStatic(settingsFor('owner'), `${path}#members`, [[`${base}/members`, rows]]);

    // Assert
    expect(memberActions(output, email)).not.toBeNull();
});

it('discards a member confirmation even if its target becomes manageable again', async () => {
    // Arrange
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0, refetchOnMount: false } } });
    function setTargetRole(role: 'write' | 'owner') {
        client.setQueryData(
            ['api', `${base}/members`],
            [
                { user: caller, role: 'admin' },
                { user: owner, role }
            ]
        );
    }
    setTargetRole('write');

    await withMounted(
        settingsFor('admin'),
        async (output) => {
            const actions = memberActions(output, owner.email);

            if (!actions) throw new Error('Expected member actions');

            // Act
            await act(async () => actions.dispatchEvent(new MouseEvent('click', { bubbles: true })));

            const remove = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
                (item) => item.textContent === 'Remove member'
            );

            if (!remove) throw new Error('Expected the remove member action');

            await act(async () => remove.click());
            expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain(owner.name);

            await act(async () => setTargetRole('owner'));

            // Assert
            await waitForRender(() => expect(memberActions(output, owner.email)).toBeNull());
            expect(document.querySelector('[role="alertdialog"]')).toBeNull();
            await act(async () => setTargetRole('write'));
            await waitForRender(() => expect(memberActions(output, owner.email)).not.toBeNull());
            expect(document.querySelector('[role="alertdialog"]')).toBeNull();
        },
        { path: `${path}#members`, client }
    );
});

it.each([
    { role: 'maintain', options: ['read', 'write', 'maintain'] },
    { role: 'admin', options: ['read', 'write', 'maintain', 'admin'] },
    { role: 'owner', options: ['read', 'write', 'maintain', 'admin'] }
] as const)('offers only permitted invitation roles to $role callers', async ({ role, options }) => {
    // Arrange
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0, refetchOnMount: false } } });

    client.setQueryData(['api', `${base}/invitations`], []);

    await withMounted(
        settingsFor(role),
        async (output) => {
            // Act
            const invite = [...output.querySelectorAll('button')].find(
                (button) => button.textContent === 'Invite' && !button.closest('[role="dialog"]')
            );

            if (!invite) throw new Error('Expected the invitation button');

            await act(async () => invite.click());

            const selector = document.querySelector<HTMLButtonElement>('[role="dialog"] [role="combobox"]');

            if (!selector) throw new Error('Expected the invitation role selector');

            await act(async () => selector.click());

            const listbox = referencedElement(selector.getAttribute('aria-controls'));

            if (!listbox) throw new Error('Expected the open role options');

            // Assert
            expect(selector.getAttribute('aria-expanded')).toBe('true');
            expect(
                Array.from(listbox.querySelectorAll('[role="option"]'), (option) => option.textContent?.trim())
            ).toEqual(options);
        },
        { path: `${path}#invitations`, client }
    );
});

it('discards an open invitation when maintenance access is lost', async () => {
    // Arrange
    await withOrganizationSettings(
        { access: membership, memberRows: [], fragment: 'invitations' },
        async (output, client) => {
            const invite = () =>
                [...output.querySelectorAll('button')].find((button) => button.textContent === 'Invite');
            await act(async () => invite()?.click());
            expect(document.querySelector('[role="dialog"]')).not.toBeNull();

            // Act
            await act(async () => {
                client.setQueryData(['api', base], { ...membership, role: 'read' });
            });

            // Assert
            await waitForRender(() => expect(invite()).toBeUndefined());
            expect(document.querySelector('[role="dialog"]')).toBeNull();
            await act(async () => {
                client.setQueryData(['api', base], membership);
            });
            await waitForRender(() => expect(invite()).toBeDefined());
            expect(document.querySelector('[role="dialog"]')).toBeNull();
        }
    );
});

it.each(['read', 'write'] as const)('does not offer invitations to %s callers', (role) => {
    // Act
    const output = renderStatic(settingsFor(role), `${path}#invitations`, [[`${base}/invitations`, []]]);

    // Assert
    expect(output.querySelector('h2')?.textContent).toBe('Invitations');
    expect(
        [...output.querySelectorAll('button')].find(
            (button) => button.textContent === 'Invite' && !button.closest('[role="dialog"]')
        )
    ).toBeUndefined();
});
