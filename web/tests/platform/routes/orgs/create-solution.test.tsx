// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import { act } from 'react';
import { it, expect, vi } from 'vitest';
import { withMounted } from '../../../render';
import { ApiErrorContext } from '@/lib/errors';
import userEvent from '@testing-library/user-event';
import CreateSolution from '@/platform/routes/orgs/dialogs/create-solution';

it('gates creation on inspection and validation, retaining configuration through Back and a failed submission', async () => {
    // Arrange
    const completions: string[] = [];
    const requests: Request[] = [];
    const image = 'ghcr.io/xlonglink/sample:latest';
    const metadata = { image, description: 'Sample Solution', environments: [{ name: 'API_KEY', required: true }] };
    const submissions: unknown[] = [];
    let resolveInspection: (response: Response) => void = () => undefined;
    let finishSuccess: () => void = () => undefined;
    const success = new Promise<void>((resolve) => {
        finishSuccess = resolve;
    });

    const inspectionResponse = new Promise<Response>((resolve) => {
        resolveInspection = resolve;
    });

    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        requests.push(request);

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
                onSuccess={async () => {
                    completions.push('created');
                    await success;
                }}
                onClose={() => undefined}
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
                await act(async () => events.type(input, ` ${image} `));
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
                await act(async () => events.click(retry));
                await vi.waitFor(() => expect(completions).toEqual(['created']));
                expect(retry.disabled).toBe(true);
                expect(dialog?.querySelector('form')?.getAttribute('aria-busy')).toBe('true');
                await act(async () => {
                    retry.closest('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
                });
                expect(submissions).toHaveLength(2);
                await act(async () => finishSuccess());
                await vi.waitFor(() => expect(retry.disabled).toBe(false));
            }
        );
    } finally {
        resolveInspection(Response.json(metadata));
        finishSuccess();
        transport.mockRestore();
    }
});

it.each(['success', 'failure'] as const)('ignores late inspection %s after closing', async (outcome) => {
    // Arrange
    const onClose = vi.fn();
    const onSuccess = vi.fn();
    const reportError = vi.fn();
    const requests: Request[] = [];
    let finishInspection: (response: Response) => void = () => undefined;
    const response = new Promise<Response>((resolve) => {
        finishInspection = resolve;
    });
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        requests.push(input instanceof Request ? input : new Request(input, options));
        return await response;
    });

    try {
        await withMounted(
            <ApiErrorContext value={reportError}>
                <CreateSolution organizationId="organization" onSuccess={onSuccess} onClose={onClose} />
            </ApiErrorContext>,
            async () => {
                const events = userEvent.setup();
                const dialog = document.querySelector('[role="dialog"]');
                const image = dialog?.querySelector<HTMLInputElement>('input[name="image"]');
                const form = image?.closest('form');
                if (!dialog || !image || !form) throw new Error('Expected inspection controls');

                // Act
                await act(async () => events.type(image, 'ghcr.io/xlonglink/sample:latest'));
                await act(async () => {
                    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
                    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
                });
                await vi.waitFor(() => expect(requests).toHaveLength(1));
                await act(async () => events.keyboard('{Escape}'));

                // Assert
                expect(onClose).toHaveBeenCalledOnce();
                expect(requests[0]?.signal.aborted).toBe(true);

                // Act
                await act(async () =>
                    finishInspection(
                        Response.json(
                            outcome === 'success'
                                ? { image: 'normalized:image', description: 'Late metadata' }
                                : { environments: 'invalid' }
                        )
                    )
                );

                // Assert
                await vi.waitFor(() => expect(form.getAttribute('aria-busy')).toBe('false'));
                expect(dialog.querySelector('input[name="name"]')).toBeNull();
                expect(dialog.textContent).not.toContain('Could not inspect');
                expect(reportError).not.toHaveBeenCalled();
                expect(onSuccess).not.toHaveBeenCalled();
            }
        );
    } finally {
        finishInspection(Response.json({ image: 'unused' }));
        transport.mockRestore();
    }
});

it('completes an admitted creation after the dialog unmounts', async () => {
    // Arrange
    const onSuccess = vi.fn();
    const requests: Request[] = [];
    let finishCreation: (response: Response) => void = () => undefined;
    const creation = new Promise<Response>((resolve) => {
        finishCreation = resolve;
    });
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        requests.push(request);
        if (request.method === 'GET') return Response.json({ image: 'sample:image' });
        return await creation;
    });

    try {
        await withMounted(
            <CreateSolution organizationId="organization" onSuccess={onSuccess} onClose={() => undefined} />,
            async () => {
                const events = userEvent.setup();
                const image = document.querySelector<HTMLInputElement>('input[name="image"]');
                const inspect = document.querySelector<HTMLButtonElement>('button[type="submit"]');
                if (!image || !inspect) throw new Error('Expected inspection controls');

                // Act
                await act(async () => events.type(image, 'sample:image'));
                await act(async () => events.click(inspect));
                const name = document.querySelector<HTMLInputElement>('input[name="name"]');
                const create = document.querySelector<HTMLButtonElement>('button[type="submit"]');
                if (!name || !create) throw new Error('Expected configuration controls');
                await act(async () => events.type(name, 'Sample'));
                await act(async () => events.click(create));

                // Assert
                await vi.waitFor(() => expect(requests.filter((request) => request.method === 'POST')).toHaveLength(1));
                expect(onSuccess).not.toHaveBeenCalled();
            }
        );

        // Assert
        const request = requests.find((request) => request.method === 'POST');
        if (!request) throw new Error('Expected pending creation');
        expect(request.signal.aborted).toBe(false);

        // Act
        finishCreation(new Response(null, { status: 204 }));

        // Assert
        await vi.waitFor(() => expect(onSuccess).toHaveBeenCalledOnce());
    } finally {
        finishCreation(new Response(null, { status: 204 }));
        transport.mockRestore();
    }
});

it('reports failed inspection and allows retrying the same image without losing the draft', async () => {
    // Arrange
    const image = 'ghcr.io/xlonglink/sample:latest';
    const responses: Array<(response: Response) => void> = [];
    const reportError = vi.fn();
    const onSuccess = vi.fn();
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);

        if (request.method !== 'GET' || new URL(request.url).pathname !== '/api/v1/organizations/organization/image') {
            throw new Error(`Unexpected request: ${request.method} ${request.url}`);
        }

        expect(new URL(request.url).searchParams.get('image')).toBe(image);
        return await new Promise<Response>((resolve) => responses.push(resolve));
    });

    try {
        await withMounted(
            <ApiErrorContext value={reportError}>
                <CreateSolution organizationId="organization" onSuccess={onSuccess} onClose={() => undefined} />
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
                const fail = responses[0];

                if (!fail) throw new Error('Expected pending inspection');

                await act(async () => fail(Response.json({ environments: 'invalid' })));

                // Assert
                await vi.waitFor(() => expect(reportError).toHaveBeenCalledOnce());
                expect(dialog.textContent).toContain('Could not inspect the image. Please try again.');
                expect(input.value).toBe(image);
                expect(inspect.disabled).toBe(false);
                expect(dialog.querySelector('input[name="name"]')).toBeNull();
                expect(onSuccess).not.toHaveBeenCalled();

                // Act
                await act(async () => events.click(inspect));
                await vi.waitFor(() => expect(responses).toHaveLength(2));
                expect(dialog.textContent).not.toContain('Could not inspect the image.');
                expect(inspect.disabled).toBe(true);
                const succeed = responses[1];

                if (!succeed) throw new Error('Expected inspection retry');

                await act(async () => succeed(Response.json({ image, description: 'Inspected draft' })));

                // Assert
                await vi.waitFor(() => expect(dialog.querySelector('input[name="name"]')).not.toBeNull());
                expect(dialog.querySelector<HTMLInputElement>('input[name="description"]')?.value).toBe(
                    'Inspected draft'
                );
                expect(reportError).toHaveBeenCalledOnce();
                expect(onSuccess).not.toHaveBeenCalled();
            }
        );
    } finally {
        for (const resolve of responses) resolve(Response.json({ image }));
        transport.mockRestore();
    }
});
