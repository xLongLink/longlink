// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import { onlineManager } from '@tanstack/react-query';
import { act } from 'react';
import { expect, it, vi } from 'vitest';

import * as schemas from '@/lib/generated/platform-api-v1/zod.gen';

import { membership } from '../../render';
import { base, members, withOrganizationSettings } from './settings-fixture';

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

function revocations() {
    const requests: string[] = [];
    const wasOnline = onlineManager.isOnline();
    const { promise: pendingDeletion, resolve: finishDeletion } = Promise.withResolvers<Response>();
    const { promise: pendingRefresh, resolve: finishRefresh } = Promise.withResolvers<Response>();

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
    return {
        requests,
        finishDeletion,
        finishRefresh,
        [Symbol.dispose]() {
            onlineManager.setOnline(wasOnline);
            finishDeletion(new Response(null, { status: 204 }));
            finishRefresh(Response.json([invitations[1]]));
            transport.mockRestore();
        }
    };
}

type Revocations = ReturnType<typeof revocations>;

async function revokeOffline(buttons: HTMLButtonElement[], requests: string[]) {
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
}

async function finishRemoval(
    output: HTMLElement,
    buttons: HTMLButtonElement[],
    { requests, finishDeletion }: Revocations
) {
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
}

async function revokeRemaining(output: HTMLElement, { requests, finishRefresh }: Revocations) {
    // A refreshed row remains actionable after the first submission settles.
    await act(async () => finishRefresh(Response.json([invitations[1]])));
    await vi.waitFor(() => {
        expect(output.querySelector('tbody')?.textContent).not.toContain(invitations[0].email);
        expect(output.querySelector<HTMLButtonElement>('tbody button')?.disabled).toBe(false);
    });
    await act(async () => output.querySelector<HTMLButtonElement>('tbody button')?.click());
    await vi.waitFor(() => expect(output.querySelector('tbody')?.textContent).not.toContain('@example.com'));
    expect(requests).toEqual([
        `DELETE ${base}/invitations/${invitations[0].id}`,
        `GET ${base}/invitations`,
        `DELETE ${base}/invitations/${invitations[1].id}`,
        `GET ${base}/invitations`
    ]);
}

it('attempts revocation offline and serializes rapid revocations until refresh completes, then permits another', async () => {
    // Arrange
    using session = revocations();
    await withOrganizationSettings(
        { access: membership, memberRows: members, fragment: 'invitations' },
        async (output, client) => {
            await act(async () => client.setQueryData(['api', `${base}/invitations`], invitations));
            await vi.waitFor(() => expect(output.querySelectorAll('tbody button')).toHaveLength(2));
            const buttons = [...output.querySelectorAll<HTMLButtonElement>('tbody button')];

            await revokeOffline(buttons, session.requests);
            await finishRemoval(output, buttons, session);
            await revokeRemaining(output, session);
        }
    );
});
