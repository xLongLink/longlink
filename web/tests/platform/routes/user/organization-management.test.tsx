// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import { act } from 'react';
import { ApiError } from '@/lib/api';
import { it, expect, vi } from 'vitest';
import { membership } from '../../render';
import { withMounted } from '../../../render';
import { ApiBoundary } from '@/components/api';
import { ApiErrorContext } from '@/lib/errors';
import userEvent from '@testing-library/user-event';
import Management from '@/platform/routes/user/organization-management';

const invitation = {
    id: '00000000-0000-4000-8000-000000000003',
    organization: { id: '00000000-0000-4000-8000-000000000004', name: 'Invited team', status: 'running' },
    role: 'read'
};

it('starts invitations before memberships resolve and waits for both responses', async () => {
    // Arrange
    const requests: string[] = [];
    let resolveMemberships: (response: Response) => void = () => undefined;
    let resolveInvitations: (response: Response) => void = () => undefined;

    const membershipsResponse = new Promise<Response>((resolve) => {
        resolveMemberships = resolve;
    });

    const invitationsResponse = new Promise<Response>((resolve) => {
        resolveInvitations = resolve;
    });

    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        const path = new URL(request.url).pathname;
        requests.push(`${request.method} ${path}`);

        if (path === '/api/v1/me/organizations') return membershipsResponse;

        if (path === '/api/v1/me/invitations') return invitationsResponse;

        throw new Error(`Unexpected request: ${path}`);
    });

    try {
        await withMounted(
            <ApiErrorContext value={() => undefined}>
                <ApiBoundary>
                    <Management presentation="settings" />
                </ApiBoundary>
            </ApiErrorContext>,
            async (output) => {
                // Assert
                await vi.waitFor(() =>
                    expect(requests).toEqual(
                        expect.arrayContaining(['GET /api/v1/me/organizations', 'GET /api/v1/me/invitations'])
                    )
                );

                expect(output.querySelector('[role="status"]')?.getAttribute('aria-label')).toBe('Loading page');

                // Act
                await act(async () => resolveMemberships(Response.json([membership])));

                // Assert
                expect(output.querySelector('[role="status"]')?.getAttribute('aria-label')).toBe('Loading page');
                expect(output.querySelector('table')).toBeNull();

                // Act
                await act(async () => resolveInvitations(Response.json([invitation])));

                // Assert
                await vi.waitFor(() => expect(output.querySelector('table')?.textContent).toContain('Invited team'));
                expect(output.querySelector('table')?.textContent).toContain('Acme');
                expect(output.querySelector('[data-slot="spinner"]')).toBeNull();
            }
        );
    } finally {
        resolveMemberships(Response.json([]));
        resolveInvitations(Response.json([]));
        transport.mockRestore();
    }
});

it.each([
    {
        action: 'Accept',
        method: 'POST',
        suffix: '/accept',
        membershipsAfter: [membership, { organization: invitation.organization, role: 'read' }],
        membershipNames: ['Acme', 'Invited team']
    },
    { action: 'Decline', method: 'DELETE', suffix: '', membershipsAfter: [membership], membershipNames: ['Acme'] }
])(
    'refreshes the correct resources after $action',
    async ({ action, method, suffix, membershipsAfter, membershipNames }) => {
        // Arrange
        const errors: unknown[] = [];
        let resolved = false;

        const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
            const request = input instanceof Request ? input : new Request(input, options);
            const path = new URL(request.url).pathname;

            if (request.method === method && path === `/api/v1/me/invitations/${invitation.id}${suffix}`) {
                resolved = true;

                return new Response(null, { status: 204 });
            }

            if (path === '/api/v1/me/organizations') return Response.json(resolved ? membershipsAfter : [membership]);

            if (path === '/api/v1/me/invitations') return Response.json(resolved ? [] : [invitation]);

            throw new Error(`Unexpected request: ${request.method} ${path}`);
        });

        try {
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
                    // Act
                    await vi.waitFor(() =>
                        expect(output.querySelector('table')?.textContent).toContain('Invited team')
                    );

                    const actionButton = Array.from(output.querySelectorAll('button')).find(
                        (button) => button.textContent === action
                    );

                    await act(async () => actionButton?.click());

                    const confirm = Array.from(
                        document.querySelectorAll<HTMLButtonElement>(
                            '[role="dialog"] button, [role="alertdialog"] button'
                        )
                    ).find((button) => button.textContent === action);

                    await act(async () => confirm?.click());

                    // Assert
                    await vi.waitFor(() =>
                        expect(output.querySelector('table')?.textContent).not.toContain('Invitation ·')
                    );
                    expect(Array.from(output.querySelectorAll('table a'), (link) => link.textContent)).toEqual(
                        membershipNames
                    );
                    expect(errors).toEqual([]);
                }
            );
        } finally {
            transport.mockRestore();
        }
    }
);

it.each([
    { action: 'Accept', method: 'POST', suffix: '/accept' },
    { action: 'Decline', method: 'DELETE', suffix: '' }
])('reports a failed $action once after refreshing and closes the confirmation', async ({ action, method, suffix }) => {
    // Arrange
    const requests: string[] = [];
    const errors: unknown[] = [];
    const user = userEvent.setup();
    let attempted = false;
    let finishRefresh: (response: Response) => void = () => undefined;
    const refresh = new Promise<Response>((resolve) => {
        finishRefresh = resolve;
    });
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

    try {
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
                // Act
                await vi.waitFor(() => expect(output.querySelector('table')?.textContent).toContain('Invited team'));
                const actionButton = Array.from(output.querySelectorAll('button')).find(
                    (button) => button.textContent === action
                );
                if (!actionButton) throw new Error('Expected the invitation action');
                await act(async () => actionButton.click());

                const confirm = Array.from(
                    document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button, [role="alertdialog"] button')
                ).find((button) => button.textContent === action);
                if (!confirm) throw new Error('Expected the confirmation action');
                await act(async () => confirm.click());

                // Assert
                await vi.waitFor(() =>
                    expect(requests.filter((request) => request === 'GET /api/v1/me/invitations')).toHaveLength(2)
                );
                expect(errors).toEqual([]);
                expect(confirm.disabled).toBe(true);

                if (action === 'Decline') {
                    // Act
                    const cancel = Array.from(
                        document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')
                    ).find((button) => button.textContent === 'Cancel');
                    if (!cancel) throw new Error('Expected the cancellation action');
                    await act(async () => user.click(cancel));
                    await act(async () => user.keyboard('{Escape}'));

                    // Assert
                    expect(cancel.disabled).toBe(true);
                    expect(document.querySelector('[role="alertdialog"]')).not.toBeNull();
                }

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
                expect(
                    requests.filter(
                        (request) => request === `${method} /api/v1/me/invitations/${invitation.id}${suffix}`
                    )
                ).toHaveLength(1);
            }
        );
    } finally {
        finishRefresh(Response.json([]));
        transport.mockRestore();
    }
});

it.each(['Cancel', 'Escape'])('discards a creation draft on %s and opens a fresh form', async (dismissal) => {
    // Arrange
    const user = userEvent.setup();
    const writes: string[] = [];
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        const path = new URL(request.url).pathname;
        if (request.method !== 'GET') writes.push(request.method);
        if (path === '/api/v1/me/organizations') return Response.json([membership]);
        if (path === '/api/v1/me/invitations') return Response.json([]);
        throw new Error(`Unexpected request: ${request.method} ${path}`);
    });

    try {
        await withMounted(
            <ApiErrorContext value={() => undefined}>
                <ApiBoundary>
                    <Management presentation="settings" />
                </ApiBoundary>
            </ApiErrorContext>,
            async (output) => {
                await vi.waitFor(() => expect(output.querySelector('table')?.textContent).toContain('Acme'));
                const create = Array.from(output.querySelectorAll('button')).find(
                    (button) => button.textContent === 'Create Organization'
                );
                if (!create) throw new Error('Expected the creation action');

                // Act
                await act(async () => user.click(create));
                const input = document.querySelector<HTMLInputElement>('[role="dialog"] input[name="name"]');
                if (!input) throw new Error('Expected the organization name');
                await act(async () => user.type(input, 'Discarded draft'));
                if (dismissal === 'Escape') {
                    await act(async () => user.keyboard('{Escape}'));
                } else {
                    const cancel = Array.from(
                        document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')
                    ).find((link) => link.textContent === 'Cancel');
                    if (!cancel) throw new Error('Expected the cancellation action');
                    await act(async () => user.click(cancel));
                }

                // Assert
                await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull());

                // Act
                await act(async () => user.click(create));

                // Assert
                expect(document.querySelector<HTMLInputElement>('[role="dialog"] input[name="name"]')?.value).toBe('');
                expect(writes).toEqual([]);
            }
        );
    } finally {
        transport.mockRestore();
    }
});
