// @vitest-environment happy-dom
import { QueryClient } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import { expect, it, vi } from 'vitest';

import CreateOrganization from '@/platform/routes/user/dialogs/create-organization';
import OrganizationManagement from '@/platform/routes/user/organization-management';

import { withMounted } from '../../../render';
import { membership } from '../../render';

async function validateEmpty(user: ReturnType<typeof userEvent.setup>) {
    const dialog = document.querySelector('[role="dialog"]');

    const input = dialog?.querySelector<HTMLInputElement>('input[name="name"]');
    const submit = dialog?.querySelector<HTMLButtonElement>('form button[type="submit"]');
    if (!input || !submit) throw new Error('Expected organization form and submit button');

    // Act
    await act(async () => user.click(submit));

    // Assert
    expect(dialog?.querySelector('[role="alert"]')?.textContent).toBe('Please complete this field.');
    return { dialog, input, submit };
}

async function rejectCreation(
    user: ReturnType<typeof userEvent.setup>,
    { input, submit, dialog }: Awaited<ReturnType<typeof validateEmpty>>
) {
    await act(async () => user.type(input, '  Operations  '));
    await act(async () => user.click(submit));
    await vi.waitFor(() => expect(dialog?.textContent).toContain('Could not create the organization.'));
    expect(input.value).toBe('  Operations  ');
}

function pendingCreation() {
    const { promise: response, resolve: finishRequest } = Promise.withResolvers<Response>();
    const { promise: refresh, resolve: finishRefresh } = Promise.withResolvers<Response>();
    const path = '/api/v1/me/organizations';
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0, refetchOnMount: false } } });
    client.setQueryData(['api', path], []);
    client.setQueryData(['api', '/api/v1/me/invitations'], []);
    const user = userEvent.setup();
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        if (request.method === 'POST' && new URL(request.url).pathname === '/api/v1/organizations') return response;
        if (request.method === 'GET' && new URL(request.url).pathname === path) return refresh;
        throw new Error(`Unexpected request: ${request.method} ${request.url}`);
    });
    return { client, path, user, transport, finishRequest, finishRefresh };
}

async function openCreation(output: HTMLElement, user: ReturnType<typeof userEvent.setup>) {
    const create = [...output.querySelectorAll('button')].find(
        (button) => button.textContent === 'Create Organization'
    );
    if (!create) throw new Error('Expected the creation action');
    await act(async () => user.click(create));
}

async function submitCreation(user: ReturnType<typeof userEvent.setup>) {
    const dialog = document.querySelector('[role="dialog"]');
    const input = dialog?.querySelector<HTMLInputElement>('input[name="name"]');
    const submit = dialog?.querySelector<HTMLButtonElement>('form button[type="submit"]');
    const fieldset = dialog?.querySelector('fieldset');
    if (!input || !submit || !fieldset) throw new Error('Expected the organization form');

    // Act
    await act(async () => user.type(input, membership.organization.name));
    await act(async () => user.click(submit));
    expect(dialog?.isConnected).toBe(true);
    expect(fieldset.disabled).toBe(true);
    return { input, submit, dialog, fieldset };
}

function expectPending(input: HTMLInputElement, fieldset: HTMLFieldSetElement, dialog: Element | null) {
    expect(fieldset.disabled).toBe(true);
    expect(input.value).toBe(membership.organization.name);

    expect(dialog?.isConnected).toBe(true);
}

it('validates and retries organization creation without losing the name', async () => {
    // Arrange
    const writes: unknown[] = [];
    const complete = vi.fn<() => void>();
    const refresh = vi.fn<() => Promise<void>>().mockResolvedValue();
    const user = userEvent.setup();
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        if (request.method !== 'POST' || new URL(request.url).pathname !== '/api/v1/organizations') {
            throw new Error(`Unexpected request: ${request.method} ${request.url}`);
        }
        writes.push(await request.json());
        return writes.length === 1
            ? Response.json({ detail: 'Unavailable' }, { status: 503 })
            : new Response(null, { status: 204 });
    });

    try {
        await withMounted(<CreateOrganization onSaved={refresh} onClose={complete} />, async () => {
            const draft = await validateEmpty(user);

            expect(writes).toEqual([]);
            expect(complete).not.toHaveBeenCalled();
            await rejectCreation(user, draft);

            expect(writes).toEqual([{ name: 'Operations' }]);
            expect(refresh).not.toHaveBeenCalled();
            expect(complete).not.toHaveBeenCalled();

            // The retained draft can be retried without reopening the dialog.
            await act(async () => user.click(draft.submit));
            await vi.waitFor(() => expect(complete).toHaveBeenCalledOnce());
            expect(writes).toEqual([{ name: 'Operations' }, { name: 'Operations' }]);
        });
    } finally {
        transport.mockRestore();
    }
});

it('keeps submission pending until the request and memberships refresh finish', async () => {
    // Arrange
    const { client, path, user, transport, finishRequest, finishRefresh } = pendingCreation();

    try {
        await withMounted(
            <OrganizationManagement presentation="settings" />,
            async (output) => {
                await openCreation(output, user);

                const { input, submit, dialog, fieldset } = await submitCreation(user);

                // Assert
                expect(transport).toHaveBeenCalledOnce();

                // Act
                await act(async () => finishRequest(new Response(null, { status: 204 })));
                await vi.waitFor(() => expect(client.isFetching({ queryKey: ['api', path] })).toBe(1));
                await act(async () => user.click(submit));

                // Assert
                expectPending(input, fieldset, dialog);
                expect(transport).toHaveBeenCalledTimes(2);

                // Act
                await act(async () => finishRefresh(Response.json([membership])));

                // Assert
                await vi.waitFor(() => {
                    expect(document.querySelector('[role="dialog"]')).toBeNull();
                    expect(output.querySelector('table')?.textContent).toContain(membership.organization.name);
                });
            },
            { client }
        );
    } finally {
        finishRequest(new Response(null, { status: 204 }));
        finishRefresh(Response.json([]));
        transport.mockRestore();
    }
});
