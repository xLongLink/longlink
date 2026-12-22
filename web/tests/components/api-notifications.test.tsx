// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import { useQueryClient } from '@tanstack/react-query';
import { act } from 'react';
import { toast, Toaster } from 'sonner';
import { expect, it, vi } from 'vitest';

import { ApiProvider } from '@/components/api';
import { useApiError } from '@/lib/errors';

import { mountRoot } from '../render';
import { post } from './api-request';

/** Exercises the reporter used by imperative API workflows. */
function ChangeOrder() {
    const reportError = useApiError();
    const client = useQueryClient();

    return (
        <>
            <button
                type="button"
                onClick={() => {
                    client.setQueryData(['api', '/api/v1/me'], { id: 'account-a' });
                    void post('/api/v1/orders', reportError);
                }}
            >
                Change order
            </button>
            <button
                type="button"
                onClick={() => {
                    client.setQueryData(['api', '/api/v1/me'], { id: 'account-b' });
                }}
            >
                Switch account
            </button>
        </>
    );
}

async function switchOwner(output: HTMLElement) {
    // Act
    await act(async () => output.querySelectorAll('button')[1]?.click());

    // Assert
    await vi.waitFor(() => expect(document.querySelector('[data-sonner-toast]')).toBeNull());
}

it('reports direct API failures without a legacy toast provider and clears prior-account notifications', async () => {
    // Arrange
    const transport = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(Response.json({ detail: 'Change rejected' }, { status: 403 }));

    const root = mountRoot();
    try {
        // Act
        await root.render(
            <ApiProvider platformSession>
                <ChangeOrder />
            </ApiProvider>
        );
        await act(async () => root.output.querySelector<HTMLButtonElement>('button')?.click());

        // Assert
        await vi.waitFor(() =>
            expect(document.querySelector('[data-sonner-toast]')?.textContent).toContain('Change rejected')
        );
        expect(transport).toHaveBeenCalledTimes(1);

        await switchOwner(root.output);
    } finally {
        await root.unmount();
        transport.mockRestore();
    }
});

function directRequest() {
    const { promise: response, resolve: finishRequest } = Promise.withResolvers<Response>();

    const transport = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(Response.json({ detail: 'Old account failure' }, { status: 403 }))
        .mockReturnValueOnce(response);
    const observed: { request?: Promise<void> } = {};
    /** Starts a direct request which can outlive its provider. */
    function DirectRequest() {
        const reportError = useApiError();

        return (
            <button
                type="button"
                onClick={() => {
                    observed.request = post('/api/v1/orders', reportError);
                }}
            >
                Change order
            </button>
        );
    }
    return {
        DirectRequest,
        transport,
        observed,
        finishRequest,
        async [Symbol.asyncDispose]() {
            finishRequest(Response.json({}));
            await observed.request;
            transport.mockRestore();
        }
    };
}

async function switchAccount(
    root: ReturnType<typeof mountRoot>,
    { transport, finishRequest, observed }: ReturnType<typeof directRequest>
) {
    // Act
    await act(async () => root.output.querySelector<HTMLButtonElement>('button')?.click());
    await vi.waitFor(() => expect(transport).toHaveBeenCalledTimes(2));
    await root.render(<Toaster id="other-owner" />);
    await root.render(
        <>
            <Toaster id="other-owner" />
            <ApiProvider platformSession>
                <p>Next account</p>
            </ApiProvider>
        </>
    );
    finishRequest(Response.json({ detail: 'Late old-account failure' }, { status: 403 }));
    await observed.request;
}

async function showFailure(output: HTMLElement) {
    await act(async () => output.querySelector<HTMLButtonElement>('button')?.click());

    // Assert
    await vi.waitFor(() => {
        expect(document.body.textContent).toContain('Unrelated notice');
        expect(document.body.textContent).toContain('Old account failure');
    });
}

async function expectNextAccount(unrelatedId: string | number) {
    // Assert
    await vi.waitFor(() => {
        expect(document.body.textContent).toContain('Unrelated notice');
        expect(document.body.textContent).toContain('Next account');
        expect(document.body.textContent).not.toContain('Old account failure');
        expect(document.body.textContent).not.toContain('Late old-account failure');
        expect(toast.getToasts().map((notification) => notification.id)).toEqual([unrelatedId]);
    });
}

it('dismisses only its own notifications and prevents late direct failures from reaching the next provider', async () => {
    // Arrange
    await using request = directRequest();
    const { DirectRequest } = request;
    await using root = mountRoot();

    // Act
    await root.render(
        <>
            <Toaster id="other-owner" />
            <ApiProvider platformSession>
                <DirectRequest />
            </ApiProvider>
        </>
    );
    const unrelatedId = toast('Unrelated notice', { toasterId: 'other-owner', duration: Infinity });
    try {
        await showFailure(root.output);
        await switchAccount(root, request);
        await expectNextAccount(unrelatedId);
    } finally {
        toast.dismiss(unrelatedId);
    }
});
