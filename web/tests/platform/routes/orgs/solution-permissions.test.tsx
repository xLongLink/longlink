import { it, expect, vi } from 'vitest';
// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import { withMounted } from '../../../render';
import { ApiErrorContext } from '@/lib/errors';
import { act, useEffect, useState } from 'react';
import userEvent from '@testing-library/user-event';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { SolutionPermissionsDialog } from '@/platform/routes/orgs/dialogs/solution-permissions';

function PermissionsHost() {
    const [open, setOpen] = useState(true);

    return open ? (
        <SolutionPermissionsDialog organizationId="acme" solutionId="orders" onClose={() => setOpen(false)} />
    ) : null;
}

it.each(['Cancel', 'Escape', 'Close'])('dismisses the permissions dialog with %s', async (dismissal) => {
    // Arrange
    const reportError = vi.fn<(error: unknown) => void>();
    const user = userEvent.setup();
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        const path = new URL(request.url).pathname;
        if (request.method === 'GET' && path === '/api/v1/solutions/orders/permissions') {
            return Response.json({ roles: ['read'], revision_id: '00000000-0000-4000-8000-000000000001' });
        }
        if (request.method === 'GET' && path === '/api/v1/organizations/acme/members') {
            return Response.json([]);
        }
        throw new Error(`Unexpected request: ${request.method} ${path}`);
    });

    try {
        await withMounted(
            <ApiErrorContext value={reportError}>
                <PermissionsHost />
            </ApiErrorContext>,
            async () => {
                await act(async () => vi.waitFor(() => expect(document.body.textContent).toContain('Cancel')));
                expect(document.querySelector('[role="dialog"]')).not.toBeNull();

                // Act
                await act(async () => {
                    if (dismissal === 'Escape') {
                        await user.keyboard('{Escape}');
                        return;
                    }
                    const control = [...document.querySelectorAll('button')].find(
                        (item) => item.textContent === dismissal
                    );
                    if (!control) throw new Error(`Expected ${dismissal} control`);
                    await user.click(control);
                });

                // Assert
                expect(document.querySelector('[role="dialog"]')).toBeNull();
            }
        );
    } finally {
        transport.mockRestore();
    }
});

it('retries a failed assignment read within the permissions dialog', async () => {
    // Arrange
    const revision = '00000000-0000-4000-8000-000000000001';
    const member = '00000000-0000-4000-8000-000000000002';
    const reportError = vi.fn<(error: unknown) => void>();
    const user = userEvent.setup();
    let assignmentReads = 0;
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        const path = new URL(request.url).pathname;
        if (path === '/api/v1/solutions/orders/permissions') {
            return Response.json({ roles: ['read', 'write'], revision_id: revision });
        }
        if (path === '/api/v1/organizations/acme/members') {
            return Response.json([
                { user: { id: member, name: 'Alex', email: 'alex@example.com', avatar: '' }, role: 'read' }
            ]);
        }
        if (path === `/api/v1/solutions/orders/members/${member}/access`) {
            assignmentReads += 1;
            return assignmentReads === 1
                ? Response.json({ detail: 'Unavailable' }, { status: 503 })
                : Response.json({ role: 'read', revision_id: revision });
        }
        throw new Error(`Unexpected request: ${request.method} ${path}`);
    });

    try {
        await withMounted(
            <ApiErrorContext value={reportError}>
                <PermissionsHost />
            </ApiErrorContext>,
            async () => {
                await act(async () => vi.waitFor(() => expect(reportError).toHaveBeenCalledOnce()));
                const dialog = document.querySelector('[role="dialog"]');
                const retry = [...(dialog?.querySelectorAll('button') ?? [])].find(
                    (button) => button.textContent === 'Retry'
                );
                if (!retry) throw new Error('Expected dialog retry control');
                expect(dialog?.querySelector('[aria-label="Role for Alex"]')).toBeNull();

                // Act
                await act(async () => user.click(retry));

                // Assert
                await act(async () =>
                    vi.waitFor(() =>
                        expect(dialog?.querySelector('[aria-label="Role for Alex"]')?.textContent).toBe('read')
                    )
                );
                expect(document.querySelector('[role="dialog"]')).toBe(dialog);
                expect(dialog?.textContent).not.toContain('Retry');
            }
        );
    } finally {
        transport.mockRestore();
    }
});

it('discards edited drafts when the deployed permissions revision changes', async () => {
    // Arrange
    const revision = '00000000-0000-4000-8000-000000000001';
    const nextRevision = '00000000-0000-4000-8000-000000000003';
    const member = '00000000-0000-4000-8000-000000000002';
    const user = userEvent.setup();
    let client: QueryClient | undefined;
    function Host() {
        const queryClient = useQueryClient();
        useEffect(() => {
            client = queryClient;
        }, [queryClient]);
        return <PermissionsHost />;
    }
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        const path = new URL(request.url).pathname;
        if (path === '/api/v1/solutions/orders/permissions') {
            return Response.json({ roles: ['read', 'write'], revision_id: revision });
        }
        if (path === '/api/v1/organizations/acme/members') {
            return Response.json([
                { user: { id: member, name: 'Alex', email: 'alex@example.com', avatar: '' }, role: 'read' }
            ]);
        }
        if (request.method === 'GET' && path === `/api/v1/solutions/orders/members/${member}/access`) {
            return Response.json({ role: 'read', revision_id: revision });
        }
        throw new Error(`Unexpected request: ${request.method} ${path}`);
    });

    try {
        await withMounted(
            <ApiErrorContext value={vi.fn<(error: unknown) => void>()}>
                <Host />
            </ApiErrorContext>,
            async () => {
                await act(async () =>
                    vi.waitFor(() =>
                        expect(document.querySelector('[aria-label="Role for Alex"]')?.textContent).toBe('read')
                    )
                );
                const dialog = document.querySelector('[role="dialog"]');
                const trigger = dialog?.querySelector<HTMLButtonElement>('[aria-label="Role for Alex"]');
                if (!trigger) throw new Error('Expected role control');
                await act(async () => user.click(trigger));
                const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
                    (item) => item.textContent === 'write'
                );
                if (!option) throw new Error('Expected write option');
                await act(async () => user.click(option));
                const save = [...(dialog?.querySelectorAll('button') ?? [])].find(
                    (button) => button.textContent === 'Save'
                );
                if (!save || !client) throw new Error('Expected permissions controls and query client');
                expect(trigger.textContent).toBe('write');
                expect(save.disabled).toBe(false);

                // Act
                await act(async () => {
                    client?.setQueryData(['api', '/api/v1/solutions/orders/permissions'], {
                        roles: ['read', 'write'],
                        revision_id: nextRevision
                    });
                });

                // Assert
                await vi.waitFor(async () => {
                    await act(async () => {});
                    expect(dialog?.querySelector('[aria-label="Role for Alex"]')?.textContent).toBe('read');
                });
                expect(document.querySelector('[role="dialog"]')).toBe(dialog);
                const resetSave = [...(dialog?.querySelectorAll('button') ?? [])].find(
                    (button) => button.textContent === 'Save'
                );
                expect(resetSave?.disabled).toBe(true);
            }
        );
    } finally {
        transport.mockRestore();
    }
});

it.each(['read', null])('discards a reverted role draft when the saved role is %s', async (savedRole) => {
    // Arrange
    const revision = '00000000-0000-4000-8000-000000000001';
    const member = '00000000-0000-4000-8000-000000000002';
    const writes: unknown[] = [];
    const close = vi.fn<() => void>();
    const reportError = vi.fn<(error: unknown) => void>();
    const user = userEvent.setup();
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        const path = new URL(request.url).pathname;

        if (request.method === 'GET' && path === '/api/v1/solutions/orders/permissions') {
            return Response.json({ roles: ['read', 'write'], revision_id: revision });
        }

        if (request.method === 'GET' && path === '/api/v1/organizations/acme/members') {
            return Response.json([
                { user: { id: member, name: 'Alex', email: 'alex@example.com', avatar: '' }, role: 'read' }
            ]);
        }

        if (path === `/api/v1/solutions/orders/members/${member}/access`) {
            if (request.method === 'GET') return Response.json({ role: savedRole, revision_id: revision });
            if (request.method === 'PUT') {
                writes.push(await request.json());
                return new Response(null, { status: 204 });
            }
        }

        throw new Error(`Unexpected request: ${request.method} ${path}`);
    });

    try {
        await withMounted(
            <ApiErrorContext value={reportError}>
                <SolutionPermissionsDialog organizationId="acme" solutionId="orders" onClose={close} />
            </ApiErrorContext>,
            async () => {
                const dialog = document.querySelector('[role="dialog"]');
                if (!dialog) throw new Error('Expected permissions dialog');
                await vi.waitFor(() =>
                    expect(dialog.querySelector('[aria-label="Role for Alex"]')?.textContent).toBe(
                        savedRole ?? 'No access'
                    )
                );
                const trigger = dialog.querySelector<HTMLButtonElement>('[aria-label="Role for Alex"]');
                const save = Array.from(dialog.querySelectorAll('button')).find(
                    (button) => button.textContent === 'Save'
                );
                if (!trigger || !save) throw new Error('Expected permissions controls');

                // Act
                for (const role of ['write', savedRole ?? 'No access']) {
                    await act(async () => user.click(trigger));
                    const list = document.getElementById(trigger.getAttribute('aria-controls') ?? '');
                    const option = Array.from(list?.querySelectorAll<HTMLElement>('[role="option"]') ?? []).find(
                        (item) => item.textContent === role
                    );
                    if (!option) throw new Error(`Expected role option ${role}`);
                    await act(async () => user.click(option));

                    // Assert
                    expect(trigger.textContent).toBe(role);
                    expect(save.disabled || save.getAttribute('aria-disabled') === 'true').toBe(role !== 'write');
                }

                await act(async () => user.click(save));
                expect(writes).toEqual([]);
                expect(close).not.toHaveBeenCalled();
            }
        );
    } finally {
        transport.mockRestore();
    }
});

it('retains an explicit no-access draft after save failure and retries against the deployed revision', async () => {
    // Only transport is replaced: queries, selection, disabled save state, and retry stay real.
    const revision = '00000000-0000-4000-8000-000000000001';
    const member = '00000000-0000-4000-8000-000000000002';
    const writes: unknown[] = [];
    const close = vi.fn<() => void>();
    const reportError = vi.fn<(error: unknown) => void>();
    let finishFirstWrite: (response: Response) => void = () => {};

    const firstWrite = new Promise<Response>((resolve) => {
        finishFirstWrite = resolve;
    });

    const user = userEvent.setup();
    let savedRole: string | null = 'read';

    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        const path = new URL(request.url).pathname;

        if (request.method === 'GET' && path === '/api/v1/solutions/orders/permissions') {
            return Response.json({ roles: ['read', 'write'], revision_id: revision });
        }

        if (request.method === 'GET' && path === '/api/v1/organizations/acme/members') {
            return Response.json([
                { user: { id: member, name: 'Alex', email: 'alex@example.com', avatar: '' }, role: 'read' }
            ]);
        }

        if (path === `/api/v1/solutions/orders/members/${member}/access`) {
            if (request.method === 'GET') return Response.json({ role: savedRole, revision_id: revision });

            if (request.method === 'PUT') {
                writes.push(await request.json());

                if (writes.length === 1) return await firstWrite;
                savedRole = null;

                return new Response(null, { status: 204 });
            }
        }

        throw new Error(`Unexpected request: ${request.method} ${path}`);
    });

    try {
        await withMounted(
            <ApiErrorContext value={reportError}>
                <SolutionPermissionsDialog organizationId="acme" solutionId="orders" onClose={close} />
            </ApiErrorContext>,
            async () => {
                const dialog = document.querySelector('[role="dialog"]');
                if (!dialog) throw new Error('Expected permissions dialog');
                await vi.waitFor(() =>
                    expect(dialog.querySelector('button[aria-haspopup="listbox"]')?.textContent).toBe('read')
                );
                const trigger = dialog.querySelector<HTMLButtonElement>('button[aria-haspopup="listbox"]');

                const save = Array.from(dialog.querySelectorAll('button')).find(
                    (button) => button.textContent === 'Save'
                );

                if (!trigger || !save) throw new Error('Expected permissions controls');

                expect(trigger.getAttribute('aria-label')).toBe('Role for Alex');
                expect(dialog.querySelector('[aria-label^="Clear"]')).toBeNull();
                expect(save.disabled || save.getAttribute('aria-disabled') === 'true').toBe(true);
                await act(async () => user.click(trigger));

                const noAccess = Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find(
                    (option) => option.textContent === 'No access'
                );

                if (!noAccess) throw new Error('Expected explicit no-access option');

                await act(async () => user.click(noAccess));
                expect(trigger.textContent).toBe('No access');
                expect(writes).toEqual([]);
                await act(async () => user.click(save));
                await vi.waitFor(() => expect(writes).toEqual([{ role: null, revision_id: revision }]));
                expect(trigger.disabled).toBe(true);
                await act(async () => user.click(trigger));
                expect(trigger.getAttribute('aria-expanded')).toBe('false');
                expect(close).not.toHaveBeenCalled();
                await act(async () => finishFirstWrite(Response.json({ detail: 'Try again' }, { status: 409 })));
                await vi.waitFor(() => expect(reportError).toHaveBeenCalledOnce());
                expect(trigger.textContent).toBe('No access');
                await vi.waitFor(() => expect(trigger.disabled).toBe(false));
                expect(close).not.toHaveBeenCalled();
                await act(async () => user.click(save));
                await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());
                expect(writes).toEqual([
                    { role: null, revision_id: revision },
                    { role: null, revision_id: revision }
                ]);
            }
        );
    } finally {
        transport.mockRestore();
    }
});

it('retries only the outstanding member draft after a partially successful save', async () => {
    // Arrange
    const revision = '00000000-0000-4000-8000-000000000001';
    const members = [
        { id: '00000000-0000-4000-8000-000000000002', name: 'Alex' },
        { id: '00000000-0000-4000-8000-000000000003', name: 'Blair' },
        { id: '00000000-0000-4000-8000-000000000004', name: 'Casey' }
    ];
    const writes: { memberId: string; body: unknown }[] = [];
    const close = vi.fn<() => void>();
    const reportError = vi.fn<(error: unknown) => void>();
    const user = userEvent.setup();
    let failed = false;
    const assignmentReads: string[] = [];

    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        const path = new URL(request.url).pathname;

        if (request.method === 'GET' && path === '/api/v1/solutions/orders/permissions') {
            return Response.json({ roles: ['read', 'write'], revision_id: revision });
        }

        if (request.method === 'GET' && path === '/api/v1/organizations/acme/members') {
            return Response.json(
                members.map(({ id, name }) => ({
                    user: { id, name, email: `${name.toLowerCase()}@example.com`, avatar: '' },
                    role: 'read'
                }))
            );
        }

        const member = members.find(({ id }) => path === `/api/v1/solutions/orders/members/${id}/access`);
        if (!member) throw new Error(`Unexpected request: ${request.method} ${path}`);

        if (request.method === 'GET') {
            assignmentReads.push(member.id);
            if (writes.length > 0) return Response.json({ detail: 'Unavailable' }, { status: 503 });

            return Response.json({ role: 'read', revision_id: revision });
        }

        if (request.method === 'PUT') {
            const body: unknown = await request.json();
            writes.push({ memberId: member.id, body });

            if (member.id === members[1].id && !failed) {
                failed = true;
                return Response.json({ detail: 'Try again' }, { status: 409 });
            }

            return new Response(null, { status: 204 });
        }

        throw new Error(`Unexpected request: ${request.method} ${path}`);
    });

    try {
        await withMounted(
            <ApiErrorContext value={reportError}>
                <SolutionPermissionsDialog organizationId="acme" solutionId="orders" onClose={close} />
            </ApiErrorContext>,
            async () => {
                const dialog = document.querySelector('[role="dialog"]');
                if (!dialog) throw new Error('Expected permissions dialog');
                await vi.waitFor(() =>
                    expect(dialog.querySelectorAll('button[aria-haspopup="listbox"]').length).toBe(3)
                );

                // Act
                for (const [name, role] of [
                    ['Alex', 'write'],
                    ['Blair', 'No access']
                ]) {
                    const trigger = dialog.querySelector<HTMLButtonElement>(`[aria-label="Role for ${name}"]`);
                    if (!trigger) throw new Error(`Expected role control for ${name}`);
                    await act(async () => user.click(trigger));

                    const list = document.getElementById(trigger.getAttribute('aria-controls') ?? '');
                    const option = Array.from(list?.querySelectorAll<HTMLElement>('[role="option"]') ?? []).find(
                        (item) => item.textContent === role
                    );
                    if (!option) throw new Error(`Expected role option ${role}`);
                    await act(async () => user.click(option));
                }

                const save = Array.from(dialog.querySelectorAll('button')).find(
                    (button) => button.textContent === 'Save'
                );
                if (!save) throw new Error('Expected save control');
                await act(async () => user.click(save));

                // Assert
                await vi.waitFor(() => expect(reportError).toHaveBeenCalledOnce());
                expect(close).not.toHaveBeenCalled();
                expect(writes).toEqual([
                    { memberId: members[0].id, body: { role: 'write', revision_id: revision } },
                    { memberId: members[1].id, body: { role: null, revision_id: revision } }
                ]);
                expect(dialog.querySelector('[aria-label="Role for Alex"]')?.textContent).toBe('write');
                expect(dialog.querySelector('[aria-label="Role for Blair"]')?.textContent).toBe('No access');
                expect(dialog.querySelector('[aria-label="Role for Casey"]')?.textContent).toBe('read');
                expect(assignmentReads).toHaveLength(members.length);

                // Act
                await act(async () => user.click(save));

                // Assert
                await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());
                expect(writes).toEqual([
                    { memberId: members[0].id, body: { role: 'write', revision_id: revision } },
                    { memberId: members[1].id, body: { role: null, revision_id: revision } },
                    { memberId: members[1].id, body: { role: null, revision_id: revision } }
                ]);
                expect(assignmentReads).toHaveLength(members.length);
            }
        );
    } finally {
        transport.mockRestore();
    }
});
