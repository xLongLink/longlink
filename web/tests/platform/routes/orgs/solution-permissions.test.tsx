// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import { QueryClient } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { act, useState } from 'react';
import { expect, it, vi } from 'vitest';

import { ApiErrorContext } from '@/lib/errors';
import { SolutionPermissionsDialog } from '@/platform/routes/orgs/dialogs/solution-permissions';

import { waitForRender, withMounted } from '../../../render';
import { chooseRole, permissionRequests, revision, roleControls } from './permission-fixture';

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
    using transport = permissionRequests(() => {
        throw new Error('Unexpected assignment request');
    }, []);

    await withMounted(
        <ApiErrorContext value={reportError}>
            <PermissionsHost />
        </ApiErrorContext>,
        async () => {
            await waitForRender(() => expect(document.body.textContent).toContain('Cancel'));
            expect(document.querySelector('[role="dialog"]')).not.toBeNull();

            // Act
            await act(async () => {
                if (dismissal === 'Escape') {
                    await user.keyboard('{Escape}');
                    return;
                }
                const control = [...document.querySelectorAll('button')].find((item) => item.textContent === dismissal);
                if (!control) throw new Error(`Expected ${dismissal} control`);
                await user.click(control);
            });

            // Assert
            expect(document.querySelector('[role="dialog"]')).toBeNull();
        }
    );
});

function retryAssignment() {
    let assignmentReads = 0;
    return permissionRequests((request) => {
        if (request.method !== 'GET') throw new Error('Expected assignment read');
        assignmentReads += 1;
        return assignmentReads === 1
            ? Response.json({ detail: 'Unavailable' }, { status: 503 })
            : Response.json({ role: 'read', revision_id: revision });
    });
}

it('retries a failed assignment read within the permissions dialog', async () => {
    // Arrange
    const reportError = vi.fn<(error: unknown) => void>();
    const user = userEvent.setup();
    using transport = retryAssignment();
    await withMounted(
        <ApiErrorContext value={reportError}>
            <PermissionsHost />
        </ApiErrorContext>,
        async () => {
            await waitForRender(() => expect(reportError).toHaveBeenCalledOnce());
            const dialog = document.querySelector('[role="dialog"]');
            const retry = [...(dialog?.querySelectorAll('button') ?? [])].find(
                (button) => button.textContent === 'Retry'
            );
            if (!retry) throw new Error('Expected dialog retry control');
            expect(dialog?.querySelector('[aria-label="Role for Alex"]')).toBeNull();

            // Act
            await act(async () => user.click(retry));

            // Assert
            await waitForRender(() =>
                expect(dialog?.querySelector('[aria-label="Role for Alex"]')?.textContent).toBe('read')
            );
            expect(document.querySelector('[role="dialog"]')).toBe(dialog);
            expect(dialog?.textContent).not.toContain('Retry');
        }
    );
});

async function editRole(user: ReturnType<typeof userEvent.setup>) {
    const { dialog, trigger, save } = await roleControls('read');
    await chooseRole(user, trigger, 'write');
    expect(trigger.textContent).toBe('write');
    expect(save.disabled).toBe(false);
    return dialog;
}

it('discards edited drafts when the deployed permissions revision changes', async () => {
    // Arrange
    const nextRevision = '00000000-0000-4000-8000-000000000003';
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    using transport = permissionRequests((request) => {
        if (request.method !== 'GET') throw new Error('Expected assignment read');
        return Response.json({ role: 'read', revision_id: revision });
    });
    await withMounted(
        <ApiErrorContext value={vi.fn<(error: unknown) => void>()}>
            <PermissionsHost />
        </ApiErrorContext>,
        async () => {
            const dialog = await editRole(user);
            // Act
            await act(async () => {
                client.setQueryData(['api', '/api/v1/solutions/orders/permissions'], {
                    roles: ['read', 'write'],
                    revision_id: nextRevision
                });
            });

            // Assert
            const reset = await roleControls('read');
            expect(reset.dialog).toBe(dialog);
            expect(reset.save.disabled).toBe(true);
        },
        { client }
    );
});

async function revertDraft(savedRole: string | null, user: ReturnType<typeof userEvent.setup>) {
    const { trigger, save } = await roleControls(savedRole);

    // Act
    for (const role of ['write', savedRole ?? 'No access']) {
        await chooseRole(user, trigger, role);
        // Assert
        expect(trigger.textContent).toBe(role);
        expect(save.disabled || save.getAttribute('aria-disabled') === 'true').toBe(role !== 'write');
    }

    await act(async () => user.click(save));
}

it.each(['read', null])('discards a reverted role draft when the saved role is %s', async (savedRole) => {
    // Arrange
    const writes: unknown[] = [];
    const close = vi.fn<() => void>();
    const reportError = vi.fn<(error: unknown) => void>();
    const user = userEvent.setup();
    using transport = permissionRequests(async (request) => {
        if (request.method === 'GET') return Response.json({ role: savedRole, revision_id: revision });
        if (request.method === 'PUT') {
            writes.push(await request.json());
            return new Response(null, { status: 204 });
        }
        throw new Error('Unexpected assignment request');
    });
    await withMounted(
        <ApiErrorContext value={reportError}>
            <SolutionPermissionsDialog organizationId="acme" solutionId="orders" onClose={close} />
        </ApiErrorContext>,
        async () => {
            await revertDraft(savedRole, user);
            expect(writes).toEqual([]);
            expect(close).not.toHaveBeenCalled();
        }
    );
});
