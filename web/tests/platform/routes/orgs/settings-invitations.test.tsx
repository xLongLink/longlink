// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import { expect, it, vi } from 'vitest';

import * as schemas from '@/lib/generated/platform-api-v1/zod.gen';

import { membership } from '../../render';
import { base, members, withOrganizationSettings } from './settings-fixture';

function retryTransport() {
    const invitation = schemas.zOrganizationInvitationResponse.parse({
        id: '00000000-0000-4000-8000-000000000005',
        email: 'first@example.com',
        role: 'admin',
        created_at: '2026-10-02T00:00:00Z'
    });

    let attempts = 0;
    const requests: string[] = [];
    const { promise: pendingRefresh, resolve: finishRefresh } = Promise.withResolvers<Response>();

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
    return {
        invitation,
        requests,
        finishRefresh,
        [Symbol.dispose]() {
            finishRefresh(Response.json([invitation]));
            transport.mockRestore();
        }
    };
}

async function openInvitation(output: HTMLElement) {
    const events = userEvent.setup();
    const open = [...output.querySelectorAll('button')].find((button) => button.textContent === 'Invite');

    if (!open) throw new Error('Expected the invitation action');

    // Act
    await act(async () => events.click(open));
    const email = document.querySelector<HTMLInputElement>('[role="dialog"] input[name="email"]');
    const role = document.querySelector<HTMLElement>('#invite-role');
    const submit = document.querySelector<HTMLButtonElement>('[role="dialog"] button[type="submit"]');

    if (!email || !role || !submit) throw new Error('Expected the invitation form');
    return { events, email, role, submit };
}

type InviteForm = Awaited<ReturnType<typeof openInvitation>>;

async function inviteAdmin(
    { events, email, role, submit }: InviteForm,
    { invitation }: ReturnType<typeof retryTransport>
) {
    await act(async () => events.type(email, invitation.email));
    await act(async () => events.click(role));
    const admin = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
        (option) => option.textContent === 'admin'
    );

    if (!admin) throw new Error('Expected an owner to be able to invite an admin');
    await act(async () => events.click(admin));
    await act(async () => events.click(submit));
}

async function expectDraft(
    output: HTMLElement,
    { email, submit }: InviteForm,
    { invitation }: ReturnType<typeof retryTransport>
) {
    // Assert
    await vi.waitFor(() =>
        expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
            'Could not send the invitation. Please try again.'
        )
    );
    expect(email.value).toBe(invitation.email);
    expect(submit.disabled).toBe(false);
    await vi.waitFor(() => expect(output.querySelector('table')?.textContent).toContain(invitation.email));
}

it('retains a failed invitation draft, refreshes saved invitations, and retries successfully', async () => {
    // Arrange
    using session = retryTransport();
    const { requests, finishRefresh, invitation } = session;
    await withOrganizationSettings(
        { access: membership, memberRows: members, fragment: 'invitations', expectedErrors: [expect.any(Error)] },
        async (output) => {
            const form = await openInvitation(output);
            await inviteAdmin(form, session);
            await expectDraft(output, form, session);
            // Act
            await act(async () => form.events.click(form.submit));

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
        }
    );
});

function pendingTransport() {
    const invitation = schemas.zOrganizationInvitationResponse.parse({
        id: '00000000-0000-4000-8000-000000000005',
        email: 'first@example.com',
        role: 'write',
        created_at: '2026-10-02T00:00:00Z'
    });

    const requests: string[] = [];

    const { promise: pendingInvitation, resolve: finishInvitation } = Promise.withResolvers<Response>();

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
    return {
        requests,
        finishInvitation,
        [Symbol.dispose]() {
            finishInvitation(new Response(null, { status: 204 }));
            transport.mockRestore();
        }
    };
}

async function openDraft(output: HTMLElement) {
    const events = userEvent.setup();

    const open = [...output.querySelectorAll('button')].find((button) => button.textContent === 'Invite');

    if (!open) throw new Error('Expected the invitation action');

    // Act
    await act(async () => open.click());

    const form = document.querySelector<HTMLFormElement>('[role="dialog"] form');
    const email = form?.querySelector<HTMLInputElement>('input[name="email"]');
    const submit = document.querySelector<HTMLButtonElement>('[role="dialog"] button[type="submit"]');

    if (!form || !email || !submit) throw new Error('Expected the invitation form');
    return { open, events, email, submit };
}

async function validateDraft({ events, email, submit }: Awaited<ReturnType<typeof openDraft>>, requests: string[]) {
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
}

async function reopenDraft(open: HTMLButtonElement) {
    const close = document.querySelector<HTMLButtonElement>('[role="dialog"] [data-slot="dialog-close"]');

    if (!close) throw new Error('Expected the pending form to remain dismissible');

    await act(async () => close.click());
    await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull());
    await act(async () => open.click());
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Invite user');
    expect(document.querySelector<HTMLInputElement>('[role="dialog"] input[name="email"]')?.value).toBe('');
    expect(document.querySelector<HTMLFieldSetElement>('[role="dialog"] fieldset')?.disabled).toBe(false);
}

it('does not dismiss a reopened invitation dialog when an earlier submission completes', async () => {
    // Arrange
    using session = pendingTransport();
    const { requests, finishInvitation } = session;
    await withOrganizationSettings(
        { access: membership, memberRows: members, fragment: 'invitations' },
        async (output) => {
            const draft = await openDraft(output);
            await validateDraft(draft, requests);
            await reopenDraft(draft.open);
            await act(async () => finishInvitation(new Response(null, { status: 204 })));

            // Assert
            await vi.waitFor(() => expect(output.querySelector('table')?.textContent).toContain('first@example.com'));

            const replacement = document.querySelector('[role="dialog"]');
            expect(replacement).not.toBeNull();
            expect(replacement?.textContent).toContain('Invite user');
            await vi.waitFor(() =>
                expect(document.querySelector<HTMLFieldSetElement>('[role="dialog"] fieldset')?.disabled).toBe(false)
            );
            expect(requests).toEqual([`POST ${base}/invitations`, `GET ${base}/invitations`]);
        }
    );
});
