// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import { act } from 'react';
import { withMounted } from '../../../render';
import { ApiErrorContext } from '@/lib/errors';
import { it, expect, vi } from 'vite-plus/test';
import userEvent from '@testing-library/user-event';
import { ApiBoundary, ApiProvider } from '@/components/api';
import * as schemas from '@/lib/generated/platform-api-v1/zod.gen';
import InvitationsSection from '@/platform/routes/orgs/invitations';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

it.each(['success', 'delivery failure'] as const)(
    'refreshes settled invitations after %s, retaining close and error ordering',
    async (result) => {
        // Arrange
        const base = '/api/v1/organizations/00000000-0000-4000-8000-000000000002';
        const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnMount: false } } });
        client.setQueryData(['api', `${base}/invitations`], []);
        const otherKey = ['api', `${base}/invitations/other`];
        client.setQueryData(otherKey, { email: 'other@example.com' });
        const reportError = vi.fn();
        const user = userEvent.setup();
        const requests: string[] = [];
        let finishRefresh: (response: Response) => void = () => undefined;
        const refresh = new Promise<Response>((resolve) => {
            finishRefresh = resolve;
        });
        const invitation = {
            id: '00000000-0000-4000-8000-000000000003',
            email: 'new@example.com',
            role: 'write',
            created_at: '2026-01-01T00:00:00Z'
        };
        const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
            const request = input instanceof Request ? input : new Request(input, options);
            const path = new URL(request.url).pathname;
            requests.push(`${request.method} ${path}`);

            if (path === `${base}/invitations`) {
                if (request.method === 'POST') {
                    expect(await request.json()).toEqual({ email: invitation.email, role: 'write' });
                    return result === 'success'
                        ? new Response(null, { status: 204 })
                        : Response.json({ detail: 'Email delivery failed' }, { status: 503 });
                }
                if (request.method === 'GET') return await refresh;
            }
            throw new Error(`Unexpected request: ${request.method} ${request.url}`);
        });

        try {
            await withMounted(
                <QueryClientProvider client={client}>
                    <ApiErrorContext value={reportError}>
                        <InvitationsSection base={base} role="owner" />
                    </ApiErrorContext>
                </QueryClientProvider>,
                async (output) => {
                    const invite = [...output.querySelectorAll('button')].find(
                        (button) => button.textContent === 'Invite'
                    );

                    if (!invite) throw new Error('Expected the invitation action');

                    // Act
                    await act(async () => user.click(invite));
                    const email = document.querySelector<HTMLInputElement>('input[name="email"]');
                    const submit = document.querySelector<HTMLButtonElement>('button[type="submit"]');

                    if (!email || !submit) throw new Error('Expected the invitation form');
                    await act(async () => user.type(email, invitation.email));
                    await act(async () => user.click(submit));

                    // Assert
                    await vi.waitFor(() =>
                        expect(requests).toEqual([`POST ${base}/invitations`, `GET ${base}/invitations`])
                    );
                    expect(client.getQueryState(otherKey)?.isInvalidated).toBe(false);
                    expect(reportError).not.toHaveBeenCalled();
                    if (result === 'success') {
                        expect(document.querySelector('[role="dialog"]')).toBeNull();
                    } else {
                        expect(document.querySelector('[role="dialog"]')).not.toBeNull();
                        expect(submit.closest('fieldset')?.disabled).toBe(true);
                        expect(email.value).toBe(invitation.email);
                    }

                    // Act
                    await act(async () => finishRefresh(Response.json([invitation])));

                    // Assert
                    await vi.waitFor(() => expect(output.textContent).toContain(invitation.email));
                    if (result === 'delivery failure') {
                        await vi.waitFor(() =>
                            expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
                                'Could not send the invitation.'
                            )
                        );
                        expect(submit.closest('fieldset')?.disabled).toBe(false);
                        expect(email.value).toBe(invitation.email);
                        expect(reportError).toHaveBeenCalledOnce();
                    } else {
                        expect(document.querySelector('[role="dialog"]')).toBeNull();
                        expect(reportError).not.toHaveBeenCalled();
                    }
                }
            );
        } finally {
            finishRefresh(Response.json([invitation]));
            transport.mockRestore();
            client.clear();
        }
    }
);

it('reports a failed post-revocation refresh without trapping the list busy and recovers on the next refresh', async () => {
    // Arrange
    const base = '/api/v1/organizations/00000000-0000-4000-8000-000000000002';
    const invitations = [
        {
            id: '00000000-0000-4000-8000-000000000003',
            email: 'first@example.com',
            role: 'read',
            created_at: '2026-01-01T00:00:00Z'
        },
        {
            id: '00000000-0000-4000-8000-000000000004',
            email: 'second@example.com',
            role: 'read',
            created_at: '2026-01-01T00:00:00Z'
        }
    ];
    const requests: string[] = [];
    let reads = 0;
    let finishRefresh: (response: Response) => void = () => {};
    const refresh = new Promise<Response>((resolve) => {
        finishRefresh = resolve;
    });
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        const path = new URL(request.url).pathname;
        requests.push(`${request.method} ${path}`);

        if (request.method === 'GET' && path === `${base}/invitations`) {
            reads++;
            if (reads === 1) return Response.json(invitations);
            if (reads === 2) return refresh;
            return Response.json([]);
        }
        if (
            request.method === 'DELETE' &&
            invitations.some((invitation) => path === `${base}/invitations/${invitation.id}`)
        ) {
            return new Response(null, { status: 204 });
        }
        throw new Error(`Unexpected request: ${request.method} ${path}`);
    });

    try {
        await withMounted(
            <ApiProvider platformSession={false}>
                <ApiBoundary>
                    <InvitationsSection base={base} role="owner" />
                </ApiBoundary>
            </ApiProvider>,
            async (output) => {
                await vi.waitFor(() => expect(output.textContent).toContain('first@example.com'));
                const buttons = Array.from(output.querySelectorAll('button')).filter(
                    (button) => button.textContent === 'Revoke'
                );
                expect(buttons).toHaveLength(2);
                const [first, second] = buttons;

                // Act
                await act(async () => first.click());

                // Assert
                await vi.waitFor(() => expect(reads).toBe(2));
                expect(first.disabled).toBe(true);
                expect(second.disabled).toBe(true);

                // Act
                await act(async () =>
                    finishRefresh(Response.json({ detail: 'Invitation list unavailable' }, { status: 503 }))
                );

                // Assert
                await vi.waitFor(() =>
                    expect(output.querySelector('[data-sonner-toast]')?.textContent).toContain(
                        'Invitation list unavailable'
                    )
                );
                await vi.waitFor(() => expect(first.disabled).toBe(false));
                expect(second.disabled).toBe(false);
                expect(first.hasAttribute('aria-busy')).toBe(false);
                expect(output.querySelector('[role="status"]')?.textContent).toBe('');
                expect(output.textContent).toContain('first@example.com');
                expect(output.textContent).toContain('second@example.com');
                expect(output.textContent).not.toContain('Unable to load this page.');
                expect(requests).toEqual([
                    `GET ${base}/invitations`,
                    `DELETE ${base}/invitations/${invitations[0].id}`,
                    `GET ${base}/invitations`
                ]);

                // Act
                await act(async () => second.click());

                // Assert
                await vi.waitFor(() => expect(output.textContent).toContain('No data'));
                expect(output.textContent).not.toContain('first@example.com');
                expect(output.textContent).not.toContain('second@example.com');
                expect(output.querySelector('[aria-busy="true"]')).toBeNull();
                expect(output.querySelector('[role="status"]')?.textContent).toBe('');
                expect(requests).toEqual([
                    `GET ${base}/invitations`,
                    `DELETE ${base}/invitations/${invitations[0].id}`,
                    `GET ${base}/invitations`,
                    `DELETE ${base}/invitations/${invitations[1].id}`,
                    `GET ${base}/invitations`
                ]);
                expect(output.querySelectorAll('[data-sonner-toast][data-type="error"]')).toHaveLength(1);
            }
        );
    } finally {
        finishRefresh(Response.json([]));
        transport.mockRestore();
    }
});

it('guards revocation through deletion and refresh, reports failure, and permits retry', async () => {
    // Arrange
    const base = '/api/v1/organizations/00000000-0000-4000-8000-000000000002';
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnMount: false } } });
    const reportError = vi.fn();
    const invitations = schemas.zOrganizationInvitationResponse.array().parse([
        {
            id: '00000000-0000-4000-8000-000000000003',
            email: 'first@example.com',
            role: 'read',
            created_at: '2026-01-01T00:00:00Z'
        },
        {
            id: '00000000-0000-4000-8000-000000000004',
            email: 'second@example.com',
            role: 'read',
            created_at: '2026-01-01T00:00:00Z'
        }
    ]);
    let failDelete: (response: Response) => void = () => {};
    const failure = new Promise<Response>((resolve) => {
        failDelete = resolve;
    });
    let finishDelete: (response: Response) => void = () => {};
    const deletion = new Promise<Response>((resolve) => {
        finishDelete = resolve;
    });
    let finishRefresh: (response: Response) => void = () => {};
    const refresh = new Promise<Response>((resolve) => {
        finishRefresh = resolve;
    });
    const requests: string[] = [];
    let deletes = 0;
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        const path = new URL(request.url).pathname;
        requests.push(`${request.method} ${path}`);

        if (request.method === 'DELETE' && path === `${base}/invitations/${invitations[0].id}`) {
            deletes++;
            return deletes === 1 ? failure : deletion;
        }
        if (request.method === 'GET' && path === `${base}/invitations`) return refresh;

        throw new Error(`Unexpected request: ${request.method} ${path}`);
    });
    client.setQueryData(['api', `${base}/invitations`], invitations);

    try {
        await withMounted(
            <QueryClientProvider client={client}>
                <ApiErrorContext value={reportError}>
                    <InvitationsSection base={base} role="owner" />
                </ApiErrorContext>
            </QueryClientProvider>,
            async (output) => {
                const buttons = Array.from(output.querySelectorAll('button')).filter(
                    (button) => button.textContent === 'Revoke'
                );
                expect(buttons).toHaveLength(2);
                const [first, second] = buttons;

                // Act
                await act(async () => {
                    first.click();
                    second.click();
                });

                // Assert
                await vi.waitFor(() => expect(requests).toHaveLength(1));
                expect(buttons.every((button) => button.disabled)).toBe(true);
                expect(first.getAttribute('aria-busy')).toBe('true');
                expect(output.querySelector('[role="status"]')?.textContent).toBe('Loading');

                // Act
                await act(async () => failDelete(Response.json({ detail: 'Cannot revoke' }, { status: 503 })));

                // Assert
                await vi.waitFor(() => expect(first.disabled).toBe(false));
                expect(reportError).toHaveBeenCalledOnce();
                expect(reportError.mock.calls[0][0]).toMatchObject({ message: 'Cannot revoke', status: 503 });
                expect(requests).toHaveLength(1);

                // Act
                await act(async () => first.click());

                // Assert
                await vi.waitFor(() => expect(requests).toHaveLength(2));
                expect(buttons.every((button) => button.disabled)).toBe(true);

                // Act
                await act(async () => finishDelete(new Response(null, { status: 204 })));

                // Assert
                await vi.waitFor(() => expect(requests[2]).toBe(`GET ${base}/invitations`));
                expect(buttons.every((button) => button.disabled)).toBe(true);
                expect(first.getAttribute('aria-busy')).toBe('true');
                expect(output.textContent).toContain('first@example.com');

                // Act
                await act(async () => second.click());

                // Assert
                expect(requests).toHaveLength(3);

                // Act
                await act(async () => finishRefresh(Response.json([invitations[1]])));

                // Assert
                await vi.waitFor(() => expect(second.disabled).toBe(false));
                expect(output.textContent).not.toContain('first@example.com');
                expect(output.textContent).toContain('second@example.com');
                expect(second.hasAttribute('aria-busy')).toBe(false);
                expect(output.querySelector('[role="status"]')?.textContent).toBe('');
                expect(reportError).toHaveBeenCalledOnce();
            }
        );
    } finally {
        failDelete(Response.json({ detail: 'Cannot revoke' }, { status: 503 }));
        finishDelete(new Response(null, { status: 204 }));
        finishRefresh(Response.json([]));
        transport.mockRestore();
        client.clear();
    }
});
