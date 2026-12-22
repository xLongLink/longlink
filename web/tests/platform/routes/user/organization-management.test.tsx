// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import { expect, it, vi } from 'vitest';

import { ApiBoundary } from '@/components/api';
import { ApiErrorContext } from '@/lib/errors';
import Management from '@/platform/routes/user/organization-management';

import { withMounted } from '../../../render';
import { membership } from '../../render';
import { invitation } from './invitation-fixture';

function pendingLists() {
    const requests: string[] = [];

    const { promise: membershipsResponse, resolve: resolveMemberships } = Promise.withResolvers<Response>();

    const { promise: invitationsResponse, resolve: resolveInvitations } = Promise.withResolvers<Response>();

    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        const path = new URL(request.url).pathname;
        requests.push(`${request.method} ${path}`);

        if (path === '/api/v1/me/organizations') return membershipsResponse;

        if (path === '/api/v1/me/invitations') return invitationsResponse;

        throw new Error(`Unexpected request: ${path}`);
    });
    return { requests, resolveMemberships, resolveInvitations, transport };
}

it('starts invitations before memberships resolve and waits for both responses', async () => {
    // Arrange
    const { requests, resolveMemberships, resolveInvitations, transport } = pendingLists();
    try {
        await withMounted(
            <ApiErrorContext value={vi.fn<() => void>()}>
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
                expect(output.querySelector('[aria-label="Loading page"]')).toBeNull();
            }
        );
    } finally {
        resolveMemberships(Response.json([]));
        resolveInvitations(Response.json([]));
        transport.mockRestore();
    }
});

function respondToInvitation(method: string, suffix: string, membershipsAfter: unknown[]) {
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
    return { errors, transport };
}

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
        const { errors, transport } = respondToInvitation(method, suffix, membershipsAfter);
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

                    const actionButton = [...output.querySelectorAll('button')].find(
                        (button) => button.textContent === action
                    );

                    await act(async () => actionButton?.click());

                    const confirm = [
                        ...document.querySelectorAll<HTMLButtonElement>(
                            '[role="dialog"] button, [role="alertdialog"] button'
                        )
                    ].find((button) => button.textContent === action);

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

async function openDraft(output: HTMLElement, user: ReturnType<typeof userEvent.setup>) {
    await vi.waitFor(() => expect(output.querySelector('table')?.textContent).toContain('Acme'));
    const create = [...output.querySelectorAll('button')].find(
        (button) => button.textContent === 'Create Organization'
    );
    if (!create) throw new Error('Expected the creation action');

    // Act
    await act(async () => user.click(create));
    const input = document.querySelector<HTMLInputElement>('[role="dialog"] input[name="name"]');
    if (!input) throw new Error('Expected the organization name');
    await act(async () => user.type(input, 'Discarded draft'));
    return create;
}

async function dismissDraft(dismissal: string, user: ReturnType<typeof userEvent.setup>) {
    if (dismissal === 'Escape') {
        await act(async () => user.keyboard('{Escape}'));
    } else {
        const cancel = [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(
            (link) => link.textContent === 'Cancel'
        );
        if (!cancel) throw new Error('Expected the cancellation action');
        await act(async () => user.click(cancel));
    }

    // Assert
    await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull());
}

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
            <ApiErrorContext value={vi.fn<() => void>()}>
                <ApiBoundary>
                    <Management presentation="settings" />
                </ApiBoundary>
            </ApiErrorContext>,
            async (output) => {
                const create = await openDraft(output, user);
                await dismissDraft(dismissal, user);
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
