// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import { z } from 'zod';
import { act } from 'react';
import { it, expect, vi } from 'vitest';
import { withMounted } from '../../../render';
import { ApiErrorContext } from '@/lib/errors';
import { apiQueryOptions } from '@/lib/react-query';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import CreateSolution from '@/platform/routes/orgs/dialogs/create-solution';

it('gates creation on inspection and validation, retaining configuration through Back and a failed submission', async () => {
    // Arrange
    const completions: string[] = [];
    const requests: Request[] = [];
    const image = 'ghcr.io/xlonglink/sample:latest';
    const metadata = { image, description: 'Sample Solution', environments: [{ name: 'API_KEY', required: true }] };
    const submissions: unknown[] = [];
    const path = '/api/v1/organizations/organization/solutions';
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    client.setQueryData(['api', path], []);
    const observer = new QueryObserver(client, {
        ...apiQueryOptions(path, z.array(z.unknown())),
        refetchOnMount: false
    });
    const unsubscribe = observer.subscribe(() => undefined);
    let finishRefresh: (response: Response) => void = () => undefined;
    const refresh = new Promise<Response>((resolve) => {
        finishRefresh = resolve;
    });
    let resolveInspection: (response: Response) => void = () => undefined;

    const inspectionResponse = new Promise<Response>((resolve) => {
        resolveInspection = resolve;
    });

    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        requests.push(request);
        if (request.method === 'GET' && new URL(request.url).pathname === path) return refresh;

        if (request.method === 'GET' && new URL(request.url).pathname === '/api/v1/organizations/organization/image') {
            return inspectionResponse;
        }

        if (
            request.method === 'POST' &&
            new URL(request.url).pathname === '/api/v1/organizations/organization/solutions'
        ) {
            submissions.push(await request.json());
            return submissions.length === 1
                ? Response.json({ detail: 'Unavailable' }, { status: 503 })
                : new Response(null, { status: 204 });
        }

        throw new Error(`Unexpected request: ${request.method} ${request.url}`);
    });

    try {
        await withMounted(
            <CreateSolution
                organizationId="organization"
                onSaved={async () => {
                    await client.invalidateQueries({ queryKey: ['api', path], exact: true });
                }}
                onClose={() => {
                    completions.push('created');
                }}
            />,
            async () => {
                const events = userEvent.setup();
                const dialog = document.querySelector('[role="dialog"]');

                const input = dialog?.querySelector<HTMLInputElement>(
                    'input[placeholder="ghcr.io/longlink/dashboard:latest"]'
                );

                const inspect = Array.from(dialog?.querySelectorAll('button') ?? []).find(
                    (button) => button.textContent === 'Inspect'
                );

                if (!input || !inspect) throw new Error('Expected image inspection controls');

                // Act
                await act(async () => events.type(input, image));
                await act(async () => events.click(inspect));

                // Assert
                await vi.waitFor(() => expect(requests).toHaveLength(1));
                expect(requests.map((request) => `${request.method} ${new URL(request.url).pathname}`)).toEqual([
                    'GET /api/v1/organizations/organization/image'
                ]);
                expect([...new URL(requests[0]?.url ?? '').searchParams]).toEqual([['image', image]]);
                expect(input.disabled || input.closest('fieldset')?.disabled).toBe(true);
                expect(dialog?.querySelector('input[name="name"]')).toBeNull();
                expect(completions).toEqual([]);

                // Act
                await act(async () => resolveInspection(Response.json(metadata)));

                // Assert
                await vi.waitFor(() => expect(dialog?.querySelector('input[name="name"]')).not.toBeNull());
                expect(dialog?.querySelector('input[name="image"]')).toBeNull();
                expect(dialog?.querySelector<HTMLInputElement>('input[name="description"]')?.value).toBe(
                    'Sample Solution'
                );
                expect(requests).toHaveLength(1);
                expect(completions).toEqual([]);

                const name = dialog?.querySelector<HTMLInputElement>('input[name="name"]');
                const description = dialog?.querySelector<HTMLInputElement>('input[name="description"]');
                const secret = dialog?.querySelector<HTMLInputElement>('input[name="envs.API_KEY"]');
                const create = dialog?.querySelector<HTMLButtonElement>('button[type="submit"]');
                const back = [...(dialog?.querySelectorAll('button') ?? [])].find(
                    (button) => button.textContent === 'Back'
                );

                if (!name || !description || !secret || !create || !back)
                    throw new Error('Expected configuration controls');
                expect(secret.type).toBe('password');

                // Invalid configuration cannot create a Solution, and focus moves to the invalid field.
                await act(async () => events.click(create));
                expect(submissions).toEqual([]);
                expect(document.activeElement).toBe(name);
                await act(async () => events.type(name, 'Sample'));
                await act(async () => events.click(create));
                expect(submissions).toEqual([]);
                expect(document.activeElement).toBe(secret);
                await act(async () => events.type(secret, 'fixture-api-key'));
                await act(async () => {
                    await events.clear(description);
                    await events.type(description, 'Approvals dashboard');
                });
                await act(async () => events.click(back));

                const resume = dialog?.querySelector<HTMLButtonElement>('button[type="submit"]');
                if (!resume) throw new Error('Expected the inspection action');
                await act(async () => events.click(resume));

                const retainedName = dialog?.querySelector<HTMLInputElement>('input[name="name"]');
                const retainedSecret = dialog?.querySelector<HTMLInputElement>('input[name="envs.API_KEY"]');
                const retry = dialog?.querySelector<HTMLButtonElement>('button[type="submit"]');
                if (!retainedName || !retainedSecret || !retry) throw new Error('Expected retained configuration');
                expect(retainedName.value).toBe('Sample');
                expect(dialog?.querySelector<HTMLInputElement>('input[name="description"]')?.value).toBe(
                    'Approvals dashboard'
                );
                expect(retainedSecret.value).toBe('fixture-api-key');
                expect(requests).toHaveLength(1);

                // A failed creation keeps the configuration available for an explicit retry.
                await act(async () => events.click(retry));
                await vi.waitFor(() => expect(dialog?.textContent).toContain('Could not create the Solution.'));
                expect(completions).toEqual([]);
                expect(retainedName.value).toBe('Sample');
                expect(retainedSecret.value).toBe('fixture-api-key');
                expect(submissions).toEqual([
                    { image, name: 'Sample', description: 'Approvals dashboard', envs: { API_KEY: 'fixture-api-key' } }
                ]);
                const form = retry.form;
                if (!form) throw new Error('Expected the creation form');
                await act(async () => {
                    form.requestSubmit(retry);
                    form.requestSubmit(retry);
                });
                await vi.waitFor(() => expect(observer.getCurrentResult().isFetching).toBe(true));
                expect(completions).toEqual([]);
                expect(dialog?.querySelector('fieldset')?.disabled).toBe(true);
                await act(async () => finishRefresh(Response.json([{ id: 'created' }])));
                await vi.waitFor(() => expect(completions).toEqual(['created']));
                expect(client.getQueryData(['api', path])).toEqual([{ id: 'created' }]);
                expect(submissions).toHaveLength(2);
            },
            '/',
            client
        );
    } finally {
        resolveInspection(Response.json(metadata));
        finishRefresh(Response.json([]));
        unsubscribe();
        transport.mockRestore();
    }
});

it('reports failed inspection and allows retrying the same image without losing the draft', async () => {
    // Arrange
    const image = 'ghcr.io/xlonglink/sample:latest';
    const responses: Array<(response: Response) => void> = [];
    const reportError = vi.fn<(error: unknown) => void>();
    const onClose = vi.fn<() => void>();
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);

        if (request.method !== 'GET' || new URL(request.url).pathname !== '/api/v1/organizations/organization/image') {
            throw new Error(`Unexpected request: ${request.method} ${request.url}`);
        }

        expect(new URL(request.url).searchParams.get('image')).toBe(image);
        return await new Promise<Response>((resolve) => {
            responses.push(resolve);
        });
    });

    try {
        await withMounted(
            <ApiErrorContext value={reportError}>
                <CreateSolution organizationId="organization" onSaved={async () => {}} onClose={onClose} />
            </ApiErrorContext>,
            async () => {
                const events = userEvent.setup();
                const dialog = document.querySelector('[role="dialog"]');
                const input = dialog?.querySelector<HTMLInputElement>('input[name="image"]');
                const inspect = dialog?.querySelector<HTMLButtonElement>('button[type="submit"]');

                if (!dialog || !input || !inspect) throw new Error('Expected inspection controls');

                // Act
                await act(async () => events.type(input, image));
                await act(async () => {
                    inspect.click();
                    inspect.click();
                });
                await vi.waitFor(() => expect(responses).toHaveLength(1));
                const fail = responses.at(0);

                if (!fail) throw new Error('Expected pending inspection');

                await act(async () => fail(Response.json({ environments: 'invalid' })));

                // Assert
                await vi.waitFor(() => expect(reportError).toHaveBeenCalledOnce());
                expect(dialog.textContent).toContain('Could not inspect the image. Please try again.');
                expect(input.value).toBe(image);
                expect(inspect.disabled).toBe(false);
                expect(dialog.querySelector('input[name="name"]')).toBeNull();
                expect(onClose).not.toHaveBeenCalled();

                // Act
                await act(async () => events.click(inspect));
                await vi.waitFor(() => expect(responses).toHaveLength(2));
                expect(dialog.textContent).not.toContain('Could not inspect the image.');
                expect(inspect.disabled).toBe(true);
                const succeed = responses.at(1);

                if (!succeed) throw new Error('Expected inspection retry');

                await act(async () => succeed(Response.json({ image, description: 'Inspected draft' })));

                // Assert
                await vi.waitFor(() => expect(dialog.querySelector('input[name="name"]')).not.toBeNull());
                expect(dialog.querySelector<HTMLInputElement>('input[name="description"]')?.value).toBe(
                    'Inspected draft'
                );
                expect(reportError).toHaveBeenCalledOnce();
                expect(onClose).not.toHaveBeenCalled();
            }
        );
    } finally {
        for (const resolve of responses) resolve(Response.json({ image }));
        transport.mockRestore();
    }
});

it('cancels inspection when its creation attempt unmounts without reporting an error', async () => {
    // Arrange
    const reportError = vi.fn<(error: unknown) => void>();
    const onClose = vi.fn<() => void>();
    const requests: Request[] = [];
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        requests.push(request);
        const { promise, reject } = Promise.withResolvers<Response>();
        request.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), {
            once: true
        });
        return await promise;
    });

    try {
        await withMounted(
            <ApiErrorContext value={reportError}>
                <CreateSolution organizationId="organization" onSaved={async () => {}} onClose={onClose} />
            </ApiErrorContext>,
            async () => {
                const events = userEvent.setup();
                const input = document.querySelector<HTMLInputElement>('input[name="image"]');
                const inspect = document.querySelector<HTMLButtonElement>('[role="dialog"] button[type="submit"]');
                if (!input || !inspect) throw new Error('Expected inspection controls');

                // Act
                await act(async () => events.type(input, 'ghcr.io/xlonglink/sample:latest'));
                await act(async () => events.click(inspect));
                await vi.waitFor(() => expect(requests).toHaveLength(1));
            }
        );

        // Assert
        expect(requests[0]?.signal.aborted).toBe(true);
        expect(reportError).not.toHaveBeenCalled();
        expect(onClose).not.toHaveBeenCalled();
    } finally {
        transport.mockRestore();
    }
});
