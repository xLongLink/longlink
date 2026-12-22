// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import { QueryClient } from '@tanstack/react-query';
import { act } from 'react';
import { expect, it, vi } from 'vitest';

import { ApiBoundary, ApiProvider } from '@/components/api';
import { ApiErrorContext } from '@/lib/errors';
import * as schemas from '@/lib/generated/platform-api-v1/zod.gen';
import InvitationsSection from '@/platform/routes/orgs/invitations';

import { withMounted } from '../../../render';

const base = '/api/v1/organizations/00000000-0000-4000-8000-000000000002';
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

function revokeButtons(output: HTMLElement) {
    const buttons = [...output.querySelectorAll('button')].filter((button) => button.textContent === 'Revoke');
    expect(buttons).toHaveLength(2);
    const [first, second] = buttons;
    return { first, second, buttons };
}

type Controls = ReturnType<typeof revokeButtons>;

function failedRefresh() {
    const requests: string[] = [];
    let reads = 0;
    const { promise: refresh, resolve: finishRefresh } = Promise.withResolvers<Response>();
    async function readInvitations() {
        reads += 1;
        if (reads === 1) return Response.json(invitations);
        if (reads === 2) return refresh;
        return Response.json([]);
    }
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        const path = new URL(request.url).pathname;
        requests.push(`${request.method} ${path}`);

        if (request.method === 'GET' && path === `${base}/invitations`) {
            return readInvitations();
        }
        if (
            request.method === 'DELETE' &&
            invitations.some((invitation) => path === `${base}/invitations/${invitation.id}`)
        ) {
            return new Response(null, { status: 204 });
        }
        throw new Error(`Unexpected request: ${request.method} ${path}`);
    });
    return {
        requests,
        finishRefresh,
        get reads() {
            return reads;
        },
        [Symbol.dispose]() {
            finishRefresh(Response.json([]));
            transport.mockRestore();
        }
    };
}

type Refresh = ReturnType<typeof failedRefresh>;

async function revokeFirst({ first, second }: Controls, session: Refresh) {
    await act(async () => first.click());

    // Assert
    await vi.waitFor(() => expect(session.reads).toBe(2));
    expect(first.disabled).toBe(true);
    expect(second.disabled).toBe(true);

    // Act
    await act(async () =>
        session.finishRefresh(Response.json({ detail: 'Invitation list unavailable' }, { status: 503 }))
    );
}

async function expectRefreshError(output: HTMLElement, { first, second }: Controls, { requests }: Refresh) {
    await vi.waitFor(() =>
        expect(output.querySelector('[data-sonner-toast]')?.textContent).toContain('Invitation list unavailable')
    );
    await vi.waitFor(() => expect(first.disabled).toBe(false));
    expect(second.disabled).toBe(false);
    expect(first.hasAttribute('aria-busy')).toBe(false);
    expect(output.textContent).toContain('first@example.com');
    expect(output.textContent).toContain('second@example.com');
    expect(output.textContent).not.toContain('Unable to load this page.');
    expect(requests).toEqual([
        `GET ${base}/invitations`,
        `DELETE ${base}/invitations/${invitations[0].id}`,
        `GET ${base}/invitations`
    ]);
}

async function revokeSecond(output: HTMLElement, { second }: Controls, { requests }: Refresh) {
    await act(async () => second.click());

    // Assert
    await vi.waitFor(() => expect(output.textContent).toContain('No data'));
    expect(output.textContent).not.toContain('first@example.com');
    expect(output.textContent).not.toContain('second@example.com');
    expect(output.querySelector('[aria-busy="true"]')).toBeNull();
    expect(requests).toEqual([
        `GET ${base}/invitations`,
        `DELETE ${base}/invitations/${invitations[0].id}`,
        `GET ${base}/invitations`,
        `DELETE ${base}/invitations/${invitations[1].id}`,
        `GET ${base}/invitations`
    ]);
    expect(output.querySelectorAll('[data-sonner-toast][data-type="error"]')).toHaveLength(1);
}

it('reports a failed post-revocation refresh without trapping the list busy and recovers on the next refresh', async () => {
    // Arrange
    using session = failedRefresh();
    await withMounted(
        <ApiProvider platformSession={false}>
            <ApiBoundary>
                <InvitationsSection base={base} role="owner" />
            </ApiBoundary>
        </ApiProvider>,
        async (output) => {
            await vi.waitFor(() => expect(output.textContent).toContain('first@example.com'));
            const controls = revokeButtons(output);
            await revokeFirst(controls, session);
            await expectRefreshError(output, controls, session);
            await revokeSecond(output, controls, session);
        }
    );
});

function revocation() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnMount: false } } });
    const reportError = vi.fn<(error: unknown) => void>();
    const { promise: failure, resolve: failDelete } = Promise.withResolvers<Response>();
    const { promise: deletion, resolve: finishDelete } = Promise.withResolvers<Response>();
    const { promise: refresh, resolve: finishRefresh } = Promise.withResolvers<Response>();
    const requests: string[] = [];
    let deletes = 0;
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        const path = new URL(request.url).pathname;
        requests.push(`${request.method} ${path}`);

        if (request.method === 'DELETE' && path === `${base}/invitations/${invitations[0].id}`) {
            deletes += 1;
            return deletes === 1 ? failure : deletion;
        }
        if (request.method === 'GET' && path === `${base}/invitations`) return refresh;

        throw new Error(`Unexpected request: ${request.method} ${path}`);
    });
    client.setQueryData(['api', `${base}/invitations`], invitations);
    return {
        client,
        reportError,
        requests,
        failDelete,
        finishDelete,
        finishRefresh,
        [Symbol.dispose]() {
            failDelete(Response.json({ detail: 'Cannot revoke' }, { status: 503 }));
            finishDelete(new Response(null, { status: 204 }));
            finishRefresh(Response.json([]));
            transport.mockRestore();
        }
    };
}

type Session = ReturnType<typeof revocation>;

async function rejectDelete({ first, second, buttons }: Controls, { failDelete, reportError, requests }: Session) {
    await act(async () => {
        first.click();
        second.click();
    });

    // Assert
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    expect(buttons.every((button) => button.disabled)).toBe(true);
    expect(first.getAttribute('aria-busy')).toBe('true');

    // Act
    await act(async () => failDelete(Response.json({ detail: 'Cannot revoke' }, { status: 503 })));

    // Assert
    await vi.waitFor(() => expect(first.disabled).toBe(false));
    expect(reportError).toHaveBeenCalledOnce();
    expect(reportError.mock.calls[0][0]).toMatchObject({ message: 'Cannot revoke', status: 503 });
    expect(requests).toHaveLength(1);
}

async function retryDelete({ first, buttons }: Controls, { requests, finishDelete }: Session) {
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
}

async function finishRevocation(
    output: HTMLElement,
    { second }: Controls,
    { requests, finishRefresh, reportError }: Session
) {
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
    expect(reportError).toHaveBeenCalledOnce();
}

it('guards revocation through deletion and refresh, reports failure, and permits retry', async () => {
    // Arrange
    using session = revocation();
    const { client, reportError } = session;
    await withMounted(
        <ApiErrorContext value={reportError}>
            <InvitationsSection base={base} role="owner" />
        </ApiErrorContext>,
        async (output) => {
            const controls = revokeButtons(output);
            await rejectDelete(controls, session);
            await retryDelete(controls, session);
            await finishRevocation(output, controls, session);
        },
        { client }
    );
});
