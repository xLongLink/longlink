// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import userEvent from '@testing-library/user-event';
import { noop } from 'es-toolkit';
import { act } from 'react';
import { expect, it, vi } from 'vitest';

import { ApiErrorContext } from '@/lib/errors';
import CreateSolution from '@/platform/routes/orgs/dialogs/create-solution';

import { withMounted } from '../../../render';

const image = 'ghcr.io/xlonglink/sample:latest';
function inspections() {
    const responses: ((response: Response) => void)[] = [];
    const reportError = vi.fn<(error: unknown) => void>();
    const onClose = vi.fn<() => void>();
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);

        if (request.method !== 'GET' || new URL(request.url).pathname !== '/api/v1/organizations/organization/image') {
            throw new Error(`Unexpected request: ${request.method} ${request.url}`);
        }

        expect(new URL(request.url).searchParams.get('image')).toBe(image);
        const { promise, resolve } = Promise.withResolvers<Response>();
        responses.push(resolve);
        return await promise;
    });
    return {
        responses,
        reportError,
        onClose,
        [Symbol.dispose]() {
            for (const resolve of responses) resolve(Response.json({ image }));
            transport.mockRestore();
        }
    };
}

async function inspectTwice() {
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
    return { events, dialog, input, inspect };
}
type Controls = Awaited<ReturnType<typeof inspectTwice>>;
type Session = ReturnType<typeof inspections>;

async function failInspection({ dialog, input, inspect }: Controls, { responses, reportError, onClose }: Session) {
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
}

async function retryInspection({ dialog, events, inspect }: Controls, { responses }: Session) {
    await act(async () => events.click(inspect));
    await vi.waitFor(() => expect(responses).toHaveLength(2));
    expect(dialog.textContent).not.toContain('Could not inspect the image.');
    expect(inspect.disabled).toBe(true);
    const succeed = responses.at(1);

    if (!succeed) throw new Error('Expected inspection retry');

    await act(async () => succeed(Response.json({ image, description: 'Inspected draft' })));

    // Assert
    await vi.waitFor(() => expect(dialog.querySelector('input[name="name"]')).not.toBeNull());
    expect(dialog.querySelector<HTMLInputElement>('input[name="description"]')?.value).toBe('Inspected draft');
}

it('reports failed inspection and allows retrying the same image without losing the draft', async () => {
    // Arrange
    using session = inspections();
    const { reportError, onClose } = session;
    await withMounted(
        <ApiErrorContext value={reportError}>
            <CreateSolution organizationId="organization" onSaved={async () => noop()} onClose={onClose} />
        </ApiErrorContext>,
        async () => {
            const controls = await inspectTwice();
            await failInspection(controls, session);
            await retryInspection(controls, session);
            expect(reportError).toHaveBeenCalledOnce();
            expect(onClose).not.toHaveBeenCalled();
        }
    );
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
                <CreateSolution organizationId="organization" onSaved={async () => noop()} onClose={onClose} />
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
