// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import { act } from 'react';
import type { z } from 'zod';
import { useApi } from '@/lib/hooks/use-api';
import { Route, Routes } from 'react-router';
import { withMounted } from '../../../render';
import { ApiBoundary } from '@/components/api';
import { ApiErrorContext } from '@/lib/errors';
import { it, expect, vi } from 'vite-plus/test';
import userEvent from '@testing-library/user-event';
import Settings from '@/platform/routes/orgs/settings';
import Organization from '@/platform/layouts/organization';
import * as schemas from '@/lib/generated/platform-api-v1/zod.gen';
import { membership, user, TestAccountProvider } from '../../render';
import OrganizationAccess from '@/platform/layouts/organization-access';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';

type OrganizationMemberAccessResponse = z.output<typeof schemas.zOrganizationMemberAccessResponse>;

type UserOrganizationMembership = z.output<typeof schemas.zUserOrganizationMembership>;

const base = `/api/v1/organizations/${membership.organization.id}`;

const members = schemas.zOrganizationMemberAccessResponse.array().parse([
    { user, role: 'owner' },
    {
        user: { id: '00000000-0000-4000-8000-000000000003', name: 'Mina', email: 'mina@example.com', avatar: '' },
        role: 'read'
    },
    {
        user: { id: '00000000-0000-4000-8000-000000000004', name: 'Noah', email: 'noah@example.com', avatar: '' },
        role: 'write'
    }
]);

/** Observes the account's independently cached organization list alongside its settings. */
function AccountRole() {
    const [organizations] = useApi('/api/v1/me/organizations', schemas.zUserOrganizationMembership.array());

    return <output aria-label="Account organization role">{organizations[0]?.role}</output>;
}

/** Mounts the real membership boundary so refreshed permissions reach the settings controls. */
async function withOrganizationSettings(
    access: UserOrganizationMembership,
    memberRows: OrganizationMemberAccessResponse[],
    check: (output: HTMLElement, client: QueryClient) => Promise<void>,
    fragment = 'members',
    search = '',
    expectedErrors: unknown[] = []
) {
    const errors: unknown[] = [];

    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0, refetchOnMount: false } } });

    client.setQueryData(['api', base], access);
    client.setQueryData(['api', `${base}/tags`], []);
    client.setQueryData(['api', `${base}/members`], memberRows);
    client.setQueryData(['api', `${base}/invitations`], []);
    client.setQueryData(['api', '/api/v1/me/organizations'], [access]);

    try {
        await withMounted(
            <QueryClientProvider client={client}>
                <ApiErrorContext value={(error) => errors.push(error)}>
                    <TestAccountProvider>
                        <ApiBoundary>
                            <AccountRole />
                        </ApiBoundary>
                        <Routes>
                            <Route path="/user/organizations" element={<h1>Organizations overview</h1>} />
                            <Route element={<OrganizationAccess />}>
                                <Route element={<Organization />}>
                                    <Route path="/orgs/:organization/settings" element={<Settings />} />
                                </Route>
                            </Route>
                        </Routes>
                    </TestAccountProvider>
                </ApiErrorContext>
            </QueryClientProvider>,
            async (output) => check(output, client),
            `/orgs/${access.organization.id}/settings${search}#${fragment}`
        );
        expect(errors).toEqual(expectedErrors);
    } finally {
        client.clear();
    }
}

/** Chooses a member action through its row menu rather than invoking callbacks directly. */
async function chooseMemberAction(output: HTMLElement, name: string, label: string) {
    const row = Array.from(output.querySelectorAll('tbody tr')).find((row) => row.textContent?.includes(name));
    const menu = row?.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]');

    if (!menu) throw new Error(`Expected actions for ${name}`);

    await act(async () => menu.click());

    const popup = document.getElementById(menu.getAttribute('aria-controls') ?? '');

    if (!popup) throw new Error(`Expected the open menu for ${name}`);

    const action = Array.from(popup.querySelectorAll<HTMLElement>('[role="menuitem"]')).find((item) =>
        item.textContent?.includes(label)
    );

    if (!action) throw new Error(`Expected member action ${label}`);

    await act(async () => action.click());
}

it('refreshes current membership and account permissions after self-demotion', async () => {
    // Arrange
    const access = { ...membership, role: 'admin' } satisfies UserOrganizationMembership;
    const updatedAccess = { ...membership, role: 'read' } satisfies UserOrganizationMembership;

    const accessMembers = [
        { user, role: 'admin' },
        members[1],
        { ...members[2], role: 'owner' }
    ] satisfies OrganizationMemberAccessResponse[];

    const requests: string[] = [];

    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        const path = new URL(request.url).pathname;
        requests.push(`${request.method} ${path}`);

        if (request.method === 'PATCH' && path === `${base}/members/${user.id}`) {
            expect(await request.json()).toEqual({ role: 'read' });

            return new Response(null, { status: 204 });
        }

        if (request.method === 'GET' && path === `${base}/members`) {
            return Response.json([{ user, role: 'read' }, ...accessMembers.slice(1)]);
        }

        if (request.method === 'GET' && path === base) return Response.json(updatedAccess);

        if (request.method === 'GET' && path === '/api/v1/me/organizations') return Response.json([updatedAccess]);

        throw new Error(`Unexpected request: ${request.method} ${path}`);
    });

    try {
        await withOrganizationSettings(access, accessMembers, async (output) => {
            expect(output.querySelector('table button[aria-haspopup="menu"]')).not.toBeNull();
            expect(output.querySelector('output[aria-label="Account organization role"]')?.textContent).toBe('admin');

            // Act
            await chooseMemberAction(output, user.name, 'Set as Read');

            const confirm = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')).find(
                (button) => button.textContent === 'Confirm'
            );

            if (!confirm) throw new Error('Expected the role-change confirmation');

            await act(async () => confirm.click());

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
    } finally {
        transport.mockRestore();
    }
});

it('keeps a replacement member confirmation open when an older action completes', async () => {
    // Arrange
    const requests: string[] = [];
    let finishChange: (response: Response) => void = () => undefined;

    const pendingChange = new Promise<Response>((resolve) => {
        finishChange = resolve;
    });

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
        await withOrganizationSettings(membership, members, async (output) => {
            // Act
            await chooseMemberAction(output, 'Mina', 'Set as Write');

            const confirm = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')).find(
                (button) => button.textContent === 'Confirm'
            );

            if (!confirm) throw new Error('Expected the first role-change confirmation');

            await act(async () => confirm.click());
            await vi.waitFor(() => expect(requests).toContain(`PATCH ${base}/members/${members[1].user.id}`));

            const cancel = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')).find(
                (button) => button.textContent === 'Cancel'
            );

            if (!cancel) throw new Error('Expected the pending action to remain dismissible');

            await act(async () => cancel.click());
            await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull());
            await chooseMemberAction(output, 'Noah', 'Set as Read');
            expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Change Noah to read?');

            await act(async () => finishChange(new Response(null, { status: 204 })));

            // Assert
            await vi.waitFor(() => expect(requests).toContain(`GET ${base}/members`));
            await vi.waitFor(() =>
                expect(
                    Array.from(output.querySelectorAll('tbody tr')).find((row) => row.textContent?.includes('Mina'))
                        ?.textContent
                ).toContain('write')
            );

            const replacement = document.querySelector('[role="dialog"]');
            expect(replacement).not.toBeNull();
            expect(replacement?.textContent).toContain('Change Noah to read?');
            expect(requests).not.toContain(`PATCH ${base}/members/${members[2].user.id}`);
            expect(requests).not.toContain(`GET ${base}`);
            expect(requests).not.toContain('GET /api/v1/me/organizations');
        });
    } finally {
        finishChange(new Response(null, { status: 204 }));
        transport.mockRestore();
    }
});

it('opens organization settings sections from the toolbar menu on the first selection', async () => {
    await withOrganizationSettings(membership, members, async (output) => {
        const trigger = output.querySelector<HTMLButtonElement>('button[aria-label="Settings"]');

        if (!trigger) throw new Error('Expected the organization settings menu');

        await act(async () => trigger.click());

        const organization = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).find(
            (item) => item.textContent === 'Organization'
        );

        if (!organization) throw new Error('Expected the Organization menu item');

        await act(async () => organization.click());
        expect(output.querySelector('h2')?.textContent).toBe('General');
        expect(output.querySelector('nav a[aria-current="location"]')?.getAttribute('href')).toContain('#general');

        await act(async () => trigger.click());

        const people = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).find(
            (item) => item.textContent === 'People'
        );

        if (!people) throw new Error('Expected the People menu item');

        await act(async () => people.click());
        expect(output.querySelector('h2')?.textContent).toBe('Members');
        expect(output.querySelector('nav a[aria-current="location"]')?.getAttribute('href')).toContain('#members');
    });
});

it('falls back to General and loads the destination only after keyboard navigation', async () => {
    const requests: string[] = [];
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const path = new URL(input instanceof Request ? input.url : String(input)).pathname;
        requests.push(path);

        if (path === `${base}/registries`) return Response.json([]);
        throw new Error(`Unexpected request: ${path}`);
    });

    try {
        await withOrganizationSettings(
            membership,
            members,
            async (output) => {
                const events = userEvent.setup();
                const disclosure = Array.from(output.querySelectorAll<HTMLButtonElement>('nav button')).find(
                    (button) => button.textContent === 'Organization'
                );
                const selected = output.querySelector('a[href$="#general"][aria-current="location"]');

                if (!disclosure || !selected) throw new Error('Expected the selected General section');
                expect(output.querySelector('h2')?.textContent).toBe('General');
                expect(disclosure.getAttribute('aria-expanded')).toBe('true');
                expect(selected.closest('[inert], [hidden]')).toBeNull();

                await act(async () => {
                    disclosure.focus();
                    await events.keyboard('{Enter}');
                });
                expect(disclosure.getAttribute('aria-expanded')).toBe('false');
                const panel = document.getElementById(disclosure.getAttribute('aria-controls') ?? '');
                expect(panel === null || panel.hidden).toBe(true);

                await act(async () => events.keyboard(' '));
                expect(disclosure.getAttribute('aria-expanded')).toBe('true');

                const registries = output.querySelector<HTMLAnchorElement>('nav a[href$="#private-registries"]');

                if (!registries) throw new Error('Expected the private registries link');
                expect(registries.getAttribute('href')).toBe(
                    `/orgs/${membership.organization.id}/settings?source=directory#private-registries`
                );
                expect(requests).toEqual([]);
                await act(async () => {
                    registries.focus();
                    await events.keyboard('{Enter}');
                });
                await vi.waitFor(() => expect(output.querySelector('h2')?.textContent).toBe('Private registries'));
                expect(requests).toEqual([`${base}/registries`]);
                expect([...output.querySelectorAll('nav a[aria-current="location"]')]).toEqual([registries]);
            },
            'unknown',
            '?source=directory'
        );
    } finally {
        transport.mockRestore();
    }
});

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
        await withOrganizationSettings(access, accessMembers, async (output, client) => {
            // Act
            await chooseMemberAction(output, user.name, 'Remove member');

            const confirm = Array.from(
                document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')
            ).find((button) => button.textContent === 'Remove member');

            if (!confirm) throw new Error('Expected the self-removal confirmation');

            await act(async () => confirm.click());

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

it('attempts revocation offline and serializes rapid revocations until refresh completes, then permits another', async () => {
    // Arrange
    const invitations = schemas.zOrganizationInvitationResponse.array().parse([
        {
            id: '00000000-0000-4000-8000-000000000005',
            email: 'first@example.com',
            role: 'write',
            created_at: '2026-10-02T00:00:00Z'
        },
        {
            id: '00000000-0000-4000-8000-000000000006',
            email: 'second@example.com',
            role: 'read',
            created_at: '2026-10-02T00:00:00Z'
        }
    ]);
    const requests: string[] = [];
    const wasOnline = onlineManager.isOnline();
    let finishDeletion: (response: Response) => void = () => undefined;
    let finishRefresh: (response: Response) => void = () => undefined;
    const pendingDeletion = new Promise<Response>((resolve) => {
        finishDeletion = resolve;
    });
    const pendingRefresh = new Promise<Response>((resolve) => {
        finishRefresh = resolve;
    });

    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        const path = new URL(request.url).pathname;
        requests.push(`${request.method} ${path}`);

        if (request.method === 'DELETE' && path === `${base}/invitations/${invitations[0].id}`) {
            return pendingDeletion;
        }

        if (request.method === 'DELETE' && path === `${base}/invitations/${invitations[1].id}`) {
            return new Response(null, { status: 204 });
        }

        if (request.method === 'GET' && path === `${base}/invitations`) {
            return requests.includes(`DELETE ${base}/invitations/${invitations[1].id}`)
                ? Response.json([])
                : pendingRefresh;
        }

        throw new Error(`Unexpected request: ${request.method} ${path}`);
    });

    try {
        await withOrganizationSettings(
            membership,
            members,
            async (output, client) => {
                await act(async () => client.setQueryData(['api', `${base}/invitations`], invitations));
                await vi.waitFor(() => expect(output.querySelectorAll('tbody button')).toHaveLength(2));
                const buttons = Array.from(output.querySelectorAll<HTMLButtonElement>('tbody button'));

                // Activate different rows before React can disable either control.
                // Act
                await act(async () => {
                    onlineManager.setOnline(false);
                    buttons[0].click();
                    buttons[1].click();
                    buttons[0].click();
                });
                // Assert
                expect(requests).toEqual([`DELETE ${base}/invitations/${invitations[0].id}`]);
                await vi.waitFor(() => expect(buttons.every((button) => button.disabled)).toBe(true));
                await act(async () => buttons[1].click());
                expect(requests).toHaveLength(1);

                // The delete response must not release pending state while the list is stale.
                await act(async () => {
                    onlineManager.setOnline(true);
                    finishDeletion(new Response(null, { status: 204 }));
                });
                await vi.waitFor(() => expect(requests).toContain(`GET ${base}/invitations`));
                expect(output.querySelector('tbody')?.textContent).toContain(invitations[0].email);
                expect(buttons.every((button) => button.disabled)).toBe(true);
                await act(async () => buttons[1].click());
                expect(requests).toHaveLength(2);

                // A refreshed row remains actionable after the first submission settles.
                await act(async () => finishRefresh(Response.json([invitations[1]])));
                await vi.waitFor(() => {
                    expect(output.querySelector('tbody')?.textContent).not.toContain(invitations[0].email);
                    expect(output.querySelector<HTMLButtonElement>('tbody button')?.disabled).toBe(false);
                });
                await act(async () => output.querySelector<HTMLButtonElement>('tbody button')?.click());
                await vi.waitFor(() =>
                    expect(output.querySelector('tbody')?.textContent).not.toContain('@example.com')
                );
                expect(requests).toEqual([
                    `DELETE ${base}/invitations/${invitations[0].id}`,
                    `GET ${base}/invitations`,
                    `DELETE ${base}/invitations/${invitations[1].id}`,
                    `GET ${base}/invitations`
                ]);
            },
            'invitations'
        );
    } finally {
        onlineManager.setOnline(wasOnline);
        finishDeletion(new Response(null, { status: 204 }));
        finishRefresh(Response.json([invitations[1]]));
        transport.mockRestore();
    }
});

it('retains a failed invitation draft, refreshes saved invitations, and retries successfully', async () => {
    // Arrange
    const invitation = schemas.zOrganizationInvitationResponse.parse({
        id: '00000000-0000-4000-8000-000000000005',
        email: 'first@example.com',
        role: 'admin',
        created_at: '2026-10-02T00:00:00Z'
    });

    let attempts = 0;
    const requests: string[] = [];
    let finishRefresh: (response: Response) => void = () => undefined;
    const pendingRefresh = new Promise<Response>((resolve) => {
        finishRefresh = resolve;
    });

    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        const path = new URL(request.url).pathname;
        requests.push(`${request.method} ${path}`);

        if (request.method === 'POST' && path === `${base}/invitations`) {
            expect(await request.json()).toEqual({ email: invitation.email, role: invitation.role });
            attempts += 1;

            return attempts === 1
                ? Response.json({ detail: 'Invitation email unavailable' }, { status: 503 })
                : new Response(null, { status: 204 });
        }

        if (request.method === 'GET' && path === `${base}/invitations`) {
            return attempts === 1 ? Response.json([invitation]) : pendingRefresh;
        }

        throw new Error(`Unexpected request: ${request.method} ${path}`);
    });

    try {
        await withOrganizationSettings(
            membership,
            members,
            async (output) => {
                const events = userEvent.setup();
                const open = Array.from(output.querySelectorAll('button')).find(
                    (button) => button.textContent === 'Invite'
                );

                if (!open) throw new Error('Expected the invitation action');

                // Act
                await act(async () => events.click(open));
                const email = document.querySelector<HTMLInputElement>('[role="dialog"] input[name="email"]');
                const role = document.getElementById('invite-role');
                const submit = document.querySelector<HTMLButtonElement>('[role="dialog"] button[type="submit"]');

                if (!email || !role || !submit) throw new Error('Expected the invitation form');

                await act(async () => events.type(email, invitation.email));
                await act(async () => events.click(role));
                const admin = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
                    (option) => option.textContent === 'admin'
                );

                if (!admin) throw new Error('Expected an owner to be able to invite an admin');
                await act(async () => events.click(admin));
                await act(async () => events.click(submit));

                // Assert
                await vi.waitFor(() =>
                    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
                        'Could not send the invitation. Please try again.'
                    )
                );
                expect(email.value).toBe(invitation.email);
                expect(submit.disabled).toBe(false);
                await vi.waitFor(() => expect(output.querySelector('table')?.textContent).toContain(invitation.email));

                // Act
                await act(async () => events.click(submit));

                // Assert
                await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull());
                await vi.waitFor(() => expect(requests).toHaveLength(4));
                expect(requests).toEqual([
                    `POST ${base}/invitations`,
                    `GET ${base}/invitations`,
                    `POST ${base}/invitations`,
                    `GET ${base}/invitations`
                ]);
                await act(async () => finishRefresh(Response.json([invitation])));
            },
            'invitations',
            '',
            [expect.any(Error)]
        );
    } finally {
        finishRefresh(Response.json([invitation]));
        transport.mockRestore();
    }
});

it('does not dismiss a reopened invitation dialog when an earlier submission completes', async () => {
    // Arrange
    const invitation = schemas.zOrganizationInvitationResponse.parse({
        id: '00000000-0000-4000-8000-000000000005',
        email: 'first@example.com',
        role: 'write',
        created_at: '2026-10-02T00:00:00Z'
    });

    const requests: string[] = [];
    let finishInvitation: (response: Response) => void = () => undefined;

    const pendingInvitation = new Promise<Response>((resolve) => {
        finishInvitation = resolve;
    });

    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        const path = new URL(request.url).pathname;
        requests.push(`${request.method} ${path}`);

        if (request.method === 'POST' && path === `${base}/invitations`) {
            expect(await request.json()).toEqual({ email: 'first@example.com', role: 'write' });

            return pendingInvitation;
        }

        if (request.method === 'GET' && path === `${base}/invitations`) return Response.json([invitation]);

        throw new Error(`Unexpected request: ${request.method} ${path}`);
    });

    try {
        await withOrganizationSettings(
            membership,
            members,
            async (output) => {
                const events = userEvent.setup();

                const open = Array.from(output.querySelectorAll('button')).find(
                    (button) => button.textContent === 'Invite'
                );

                if (!open) throw new Error('Expected the invitation action');

                // Act
                await act(async () => open.click());

                const form = document.querySelector<HTMLFormElement>('[role="dialog"] form');
                const email = form?.querySelector<HTMLInputElement>('input[name="email"]');
                const submit = document.querySelector<HTMLButtonElement>('[role="dialog"] button[type="submit"]');

                if (!form || !email || !submit) throw new Error('Expected the invitation form');

                // Invalid input must not reach the write and must retain validation focus.
                await act(async () => events.click(submit));
                expect(requests).toEqual([]);
                expect(email.getAttribute('aria-invalid')).toBe('true');
                expect(document.activeElement).toBe(email);

                await act(async () => {
                    await events.type(email, 'first@example.com');
                    await events.click(submit);
                });

                await vi.waitFor(() => expect(requests).toContain(`POST ${base}/invitations`));

                const close = document.querySelector<HTMLButtonElement>('[role="dialog"] [data-slot="dialog-close"]');

                if (!close) throw new Error('Expected the pending form to remain dismissible');

                await act(async () => close.click());
                await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull());
                await act(async () => open.click());
                expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Invite user');
                expect(document.querySelector<HTMLInputElement>('[role="dialog"] input[name="email"]')?.value).toBe('');
                expect(document.querySelector<HTMLFieldSetElement>('[role="dialog"] fieldset')?.disabled).toBe(false);

                await act(async () => finishInvitation(new Response(null, { status: 204 })));

                // Assert
                await vi.waitFor(() =>
                    expect(output.querySelector('table')?.textContent).toContain('first@example.com')
                );

                const replacement = document.querySelector('[role="dialog"]');
                expect(replacement).not.toBeNull();
                expect(replacement?.textContent).toContain('Invite user');
                await vi.waitFor(() =>
                    expect(document.querySelector<HTMLFieldSetElement>('[role="dialog"] fieldset')?.disabled).toBe(
                        false
                    )
                );
                expect(requests).toEqual([`POST ${base}/invitations`, `GET ${base}/invitations`]);
            },
            'invitations'
        );
    } finally {
        finishInvitation(new Response(null, { status: 204 }));
        transport.mockRestore();
    }
});
