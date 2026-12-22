// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import { expect, it, vi } from 'vitest';

import { ApiErrorContext } from '@/lib/errors';
import { SolutionPermissionsDialog } from '@/platform/routes/orgs/dialogs/solution-permissions';

import { withMounted } from '../../../render';
import { chooseRole, members, permissionRequests, revision } from './permission-fixture';

function failedWrite() {
    const writes: unknown[] = [];
    const close = vi.fn<() => void>();
    const reportError = vi.fn<(error: unknown) => void>();

    const { promise: firstWrite, resolve: finishFirstWrite } = Promise.withResolvers<Response>();

    const user = userEvent.setup();
    let savedRole: string | null = 'read';
    const transport = permissionRequests(async (request) => {
        if (request.method === 'GET') return Response.json({ role: savedRole, revision_id: revision });

        if (request.method === 'PUT') {
            writes.push(await request.json());

            if (writes.length === 1) return await firstWrite;
            savedRole = null;

            return new Response(null, { status: 204 });
        }
        throw new Error('Unexpected assignment request');
    });
    return {
        writes,
        close,
        reportError,
        finishFirstWrite,
        user,
        [Symbol.dispose]() {
            finishFirstWrite(Response.json({ detail: 'Try again' }, { status: 409 }));
            transport[Symbol.dispose]();
        }
    };
}

async function assignmentControls() {
    const dialog = document.querySelector('[role="dialog"]');
    if (!dialog) throw new Error('Expected permissions dialog');
    await vi.waitFor(() => expect(dialog.querySelector('button[aria-haspopup="listbox"]')?.textContent).toBe('read'));
    const trigger = dialog.querySelector<HTMLButtonElement>('button[aria-haspopup="listbox"]');

    const save = [...dialog.querySelectorAll('button')].find((button) => button.textContent === 'Save');

    if (!trigger || !save) throw new Error('Expected permissions controls');

    expect(trigger.getAttribute('aria-label')).toBe('Role for Alex');
    expect(dialog.querySelector('[aria-label^="Clear"]')).toBeNull();
    expect(save.disabled || save.getAttribute('aria-disabled') === 'true').toBe(true);
    return { trigger, save };
}
type Controls = Awaited<ReturnType<typeof assignmentControls>>;
type Write = ReturnType<typeof failedWrite>;

async function clearRole({ trigger, save }: Controls, { user, writes, close }: Write) {
    await chooseRole(user, trigger, 'No access');
    expect(trigger.textContent).toBe('No access');
    expect(writes).toEqual([]);
    await act(async () => user.click(save));
    await vi.waitFor(() => expect(writes).toEqual([{ role: null, revision_id: revision }]));
    expect(trigger.disabled).toBe(true);
    await act(async () => user.click(trigger));
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(close).not.toHaveBeenCalled();
}

async function retryWrite({ trigger, save }: Controls, { user, finishFirstWrite, reportError, close, writes }: Write) {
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

it('retains an explicit no-access draft after save failure and retries against the deployed revision', async () => {
    // Only transport is replaced: queries, selection, disabled save state, and retry stay real.
    using session = failedWrite();
    const { reportError, close } = session;
    await withMounted(
        <ApiErrorContext value={reportError}>
            <SolutionPermissionsDialog organizationId="acme" solutionId="orders" onClose={close} />
        </ApiErrorContext>,
        async () => {
            const controls = await assignmentControls();
            await clearRole(controls, session);
            await retryWrite(controls, session);
        }
    );
});

function partialSave() {
    const writes: { memberId: string; body: unknown }[] = [];
    const close = vi.fn<() => void>();
    const reportError = vi.fn<(error: unknown) => void>();
    const user = userEvent.setup();
    let failed = false;
    const assignmentReads: string[] = [];

    function readAssignment(id: string) {
        assignmentReads.push(id);
        if (writes.length > 0) return Response.json({ detail: 'Unavailable' }, { status: 503 });
        return Response.json({ role: 'read', revision_id: revision });
    }

    const transport = permissionRequests(async (request, member) => {
        if (request.method === 'GET') return readAssignment(member.id);

        if (request.method === 'PUT') {
            const body: unknown = await request.json();
            writes.push({ memberId: member.id, body });

            if (member.id === members[1].id && !failed) {
                failed = true;
                return Response.json({ detail: 'Try again' }, { status: 409 });
            }

            return new Response(null, { status: 204 });
        }

        throw new Error(`Unexpected request: ${request.method} ${request.url}`);
    }, members);
    return {
        writes,
        close,
        reportError,
        user,
        assignmentReads,
        [Symbol.dispose]() {
            transport[Symbol.dispose]();
        }
    };
}

type PartialSave = ReturnType<typeof partialSave>;

async function editAssignments(user: ReturnType<typeof userEvent.setup>) {
    const dialog = document.querySelector('[role="dialog"]');
    if (!dialog) throw new Error('Expected permissions dialog');
    await vi.waitFor(() => expect(dialog.querySelectorAll('button[aria-haspopup="listbox"]').length).toBe(3));

    // Act
    for (const [name, role] of [
        ['Alex', 'write'],
        ['Blair', 'No access']
    ]) {
        const trigger = dialog.querySelector<HTMLButtonElement>(`[aria-label="Role for ${name}"]`);
        if (!trigger) throw new Error(`Expected role control for ${name}`);
        await chooseRole(user, trigger, role);
    }

    const save = [...dialog.querySelectorAll('button')].find((button) => button.textContent === 'Save');
    if (!save) throw new Error('Expected save control');
    return { dialog, save };
}

async function checkPartialSave(dialog: Element, { reportError, close, writes, assignmentReads }: PartialSave) {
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
}

it('retries only the outstanding member draft after a partially successful save', async () => {
    // Arrange
    using session = partialSave();
    const { reportError, close, user, writes, assignmentReads } = session;
    await withMounted(
        <ApiErrorContext value={reportError}>
            <SolutionPermissionsDialog organizationId="acme" solutionId="orders" onClose={close} />
        </ApiErrorContext>,
        async () => {
            const { dialog, save } = await editAssignments(user);
            await act(async () => user.click(save));
            await checkPartialSave(dialog, session);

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
});
