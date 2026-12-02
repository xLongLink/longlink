// @vitest-environment happy-dom
import { z } from 'zod';
import { act } from 'react';
import { withMounted } from '../../../render';
import { it, expect, vi } from 'vite-plus/test';
import { apiQueryOptions } from '@/lib/react-query';
import userEvent from '@testing-library/user-event';
import CreateOrganization from '@/platform/routes/user/dialogs/create-organization';
import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query';

it('validates and retries organization creation without losing the name', async () => {
    // Arrange
    const writes: unknown[] = [];
    const complete = vi.fn(async () => {});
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
        await withMounted(<CreateOrganization onClose={complete} />, async () => {
            const dialog = document.querySelector('[role="dialog"]');

            const input = dialog?.querySelector<HTMLInputElement>('input[name="name"]');
            const submit = dialog?.querySelector<HTMLButtonElement>('form button[type="submit"]');
            if (!input || !submit) throw new Error('Expected organization form and submit button');

            // Act
            await act(async () => user.click(submit));

            // Assert
            expect(dialog?.querySelector('[role="alert"]')?.textContent).toBe('Please complete this field.');
            expect(writes).toEqual([]);
            expect(complete).not.toHaveBeenCalled();
            await act(async () => user.type(input, '  Operations  '));
            await act(async () => user.click(submit));
            await vi.waitFor(() => expect(dialog?.textContent).toContain('Could not create the organization.'));
            expect(input.value).toBe('  Operations  ');
            expect(writes).toEqual([{ name: 'Operations' }]);
            expect(complete).not.toHaveBeenCalled();

            // The retained draft can be retried without reopening the dialog.
            await act(async () => user.click(submit));
            await vi.waitFor(() => expect(complete).toHaveBeenCalledOnce());
            expect(writes).toEqual([{ name: 'Operations' }, { name: 'Operations' }]);
        });
    } finally {
        transport.mockRestore();
    }
});

it('keeps submission pending until the request and memberships refresh finish', async () => {
    // Arrange
    let finishRequest: (response: Response) => void = () => undefined;
    let finishRefresh: (response: Response) => void = () => undefined;
    const response = new Promise<Response>((resolve) => {
        finishRequest = resolve;
    });
    const refresh = new Promise<Response>((resolve) => {
        finishRefresh = resolve;
    });
    const path = '/api/v1/me/organizations';
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    client.setQueryData(['api', path], []);
    const observer = new QueryObserver(client, {
        ...apiQueryOptions(path, z.array(z.unknown())),
        refetchOnMount: false
    });
    const unsubscribe = observer.subscribe(() => undefined);
    const close = vi.fn();
    const user = userEvent.setup();
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        if (request.method === 'POST' && new URL(request.url).pathname === '/api/v1/organizations') return response;
        if (request.method === 'GET' && new URL(request.url).pathname === path) return refresh;
        throw new Error(`Unexpected request: ${request.method} ${request.url}`);
    });

    try {
        await withMounted(
            <QueryClientProvider client={client}>
                <CreateOrganization onClose={close} />
            </QueryClientProvider>,
            async () => {
                const dialog = document.querySelector('[role="dialog"]');
                const input = dialog?.querySelector<HTMLInputElement>('input[name="name"]');
                const submit = dialog?.querySelector<HTMLButtonElement>('form button[type="submit"]');
                const fieldset = dialog?.querySelector('fieldset');
                if (!input || !submit || !fieldset) throw new Error('Expected the organization form');

                // Act
                await act(async () => user.type(input, 'Operations'));
                await act(async () => user.click(submit));

                // Assert
                expect(transport).toHaveBeenCalledOnce();
                expect(close).not.toHaveBeenCalled();
                expect(fieldset.disabled).toBe(true);

                // Act
                await act(async () => finishRequest(new Response(null, { status: 204 })));
                await vi.waitFor(() => expect(observer.getCurrentResult().isFetching).toBe(true));
                await act(async () => user.click(submit));

                // Assert
                expect(fieldset.disabled).toBe(true);
                expect(input.value).toBe('Operations');
                expect(transport).toHaveBeenCalledTimes(2);
                expect(close).not.toHaveBeenCalled();

                // Act
                await act(async () => finishRefresh(Response.json([{ id: 'created' }])));

                // Assert
                await vi.waitFor(() => expect(fieldset.disabled).toBe(false));
                expect(close).toHaveBeenCalledOnce();
                expect(client.getQueryData(['api', path])).toEqual([{ id: 'created' }]);
            }
        );
    } finally {
        finishRequest(new Response(null, { status: 204 }));
        finishRefresh(Response.json([]));
        unsubscribe();
        client.clear();
        transport.mockRestore();
    }
});
