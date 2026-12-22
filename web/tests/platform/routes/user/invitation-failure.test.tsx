// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import { expect, it, vi } from 'vitest';

import { ApiBoundary } from '@/components/api';
import { ApiError } from '@/lib/api';
import { ApiErrorContext } from '@/lib/errors';
import Management from '@/platform/routes/user/organization-management';

import { withMounted } from '../../../render';
import { membership } from '../../render';
import { invitation } from './invitation-fixture';

function expiredInvitation(method: string, suffix: string) {
    const requests: string[] = [];
    const errors: unknown[] = [];
    const user = userEvent.setup();
    let attempted = false;
    const { promise: refresh, resolve: finishRefresh } = Promise.withResolvers<Response>();
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        const path = new URL(request.url).pathname;
        requests.push(`${request.method} ${path}`);

        if (request.method === method && path === `/api/v1/me/invitations/${invitation.id}${suffix}`) {
            attempted = true;
            return Response.json({ detail: 'Invitation expired' }, { status: 410 });
        }

        if (path === '/api/v1/me/organizations') return Response.json([membership]);
        if (path === '/api/v1/me/invitations') return attempted ? refresh : Response.json([invitation]);

        throw new Error(`Unexpected request: ${request.method} ${path}`);
    });
    return {
        requests,
        errors,
        user,
        finishRefresh,
        [Symbol.dispose]() {
            finishRefresh(Response.json([]));
            transport.mockRestore();
        }
    };
}

async function confirmInvitation(output: HTMLElement, action: string) {
    // Act
    await vi.waitFor(() => expect(output.querySelector('table')?.textContent).toContain('Invited team'));
    const actionButton = [...output.querySelectorAll('button')].find((button) => button.textContent === action);
    if (!actionButton) throw new Error('Expected the invitation action');
    await act(async () => actionButton.click());

    const confirm = [
        ...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button, [role="alertdialog"] button')
    ].find((button) => button.textContent === action);
    if (!confirm) throw new Error('Expected the confirmation action');
    await act(async () => confirm.click());
    return confirm;
}

async function tryCancel(user: ReturnType<typeof userEvent.setup>) {
    // Act
    const cancel = [...document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')].find(
        (button) => button.textContent === 'Cancel'
    );
    if (!cancel) throw new Error('Expected the cancellation action');
    await act(async () => user.click(cancel));
    await act(async () => user.keyboard('{Escape}'));

    // Assert
    expect(cancel.disabled).toBe(true);
    expect(document.querySelector('[role="alertdialog"]')).not.toBeNull();
}

async function expectExpired(output: HTMLElement, { finishRefresh, errors }: ReturnType<typeof expiredInvitation>) {
    // Act
    await act(async () => finishRefresh(Response.json([])));

    // Assert
    await vi.waitFor(() => {
        expect(document.querySelector('[role="dialog"], [role="alertdialog"]')).toBeNull();
        expect(errors).toHaveLength(1);
    });
    expect(errors[0]).toBeInstanceOf(ApiError);
    expect(errors[0]).toMatchObject({ status: 410, message: 'Invitation expired' });
    expect(output.querySelector('table')?.textContent).not.toContain('Invited team');
    expect(output.querySelector('table')?.textContent).toContain('Acme');
}

it.each([
    { action: 'Accept', method: 'POST', suffix: '/accept' },
    { action: 'Decline', method: 'DELETE', suffix: '' }
])('reports a failed $action once after refreshing and closes the confirmation', async ({ action, method, suffix }) => {
    // Arrange
    using session = expiredInvitation(method, suffix);
    const { errors, user, requests } = session;
    await withMounted(
        <ApiErrorContext
            value={(error) => {
                errors.push(error);
            }}
        >
            <ApiBoundary>
                <Management presentation="settings" />
            </ApiBoundary>
        </ApiErrorContext>,
        async (output) => {
            const confirm = await confirmInvitation(output, action);
            // Assert
            await vi.waitFor(() =>
                expect(requests.filter((request) => request === 'GET /api/v1/me/invitations')).toHaveLength(2)
            );
            expect(errors).toEqual([]);
            expect(confirm.disabled).toBe(true);

            if (action === 'Decline') await tryCancel(user);
            await expectExpired(output, session);
            expect(
                requests.filter((request) => request === `${method} /api/v1/me/invitations/${invitation.id}${suffix}`)
            ).toHaveLength(1);
        }
    );
});
