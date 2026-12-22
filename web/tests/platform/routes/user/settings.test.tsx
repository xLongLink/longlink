// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import { useQuery } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import { expect, it, vi } from 'vitest';

import { ApiBoundary } from '@/components/api';
import { ApiErrorContext } from '@/lib/errors';
import { CurrentUserContext } from '@/platform/hooks/use-user';
import Page from '@/platform/routes/user/settings';

import { withMounted } from '../../../render';
import { user } from '../../render';

/** Publishes authoritative profile responses through the account observer. */
function AccountSettings() {
    const currentUser = useQuery({ queryKey: ['api', '/api/v1/me'], initialData: user, enabled: false });

    return (
        <CurrentUserContext value={currentUser}>
            <ApiBoundary>
                <Page />
            </ApiBoundary>
            <output aria-label="Authenticated account name">{currentUser.data.name}</output>
        </CurrentUserContext>
    );
}

async function editName(output: HTMLElement) {
    const events = userEvent.setup();
    const input = output.querySelector('input');

    if (!input) throw new Error('Username input is missing');
    expect(input.value).toBe('Owner');
    expect(output.textContent).toContain('owner@example.com');

    // Act
    await act(async () => {
        await events.clear(input);
        await events.type(input, '  Updated Owner  ');
    });
    return { events, input, output };
}

type NameDraft = Awaited<ReturnType<typeof editName>>;

async function blurDraft({ events, input, output }: NameDraft, requests: Request[]) {
    // Act
    await act(async () => events.tab());

    // Assert
    await vi.waitFor(() => expect(input.readOnly).toBe(true));
    expect(requests.map((request) => `${request.method} ${new URL(request.url).pathname}`)).toEqual([
        'PATCH /api/v1/me'
    ]);
    expect(await requests[0]?.clone().json()).toEqual({ name: 'Updated Owner' });
    expect(output.querySelector('output')?.textContent).toBe('Owner');

    await act(async () => {
        await events.click(input);
        await events.tab();
    });
    expect(requests).toHaveLength(1);
}

async function expectSavedName({ events, input, output }: NameDraft) {
    // Assert
    await vi.waitFor(() => {
        expect(input.readOnly).toBe(false);
        expect(input.value).toBe('Canonical Owner');
        expect(output.querySelector('output')?.textContent).toBe('Canonical Owner');
    });
    expect(output.querySelector('h1')?.textContent).toBe('Canonical Owner');

    // Act
    await act(async () => {
        await events.click(input);
        await events.tab();
    });
}

it('trims blur saves, locks the pending field, and publishes the canonical account name', async () => {
    // Arrange
    const errors: unknown[] = [];
    const requests: Request[] = [];

    const { promise: saveResponse, resolve: resolveSave } = Promise.withResolvers<Response>();

    const canonicalUser = { ...user, name: 'Canonical Owner' };

    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        requests.push(request);

        if (request.method === 'PATCH' && new URL(request.url).pathname === '/api/v1/me') return saveResponse;

        throw new Error(`Unexpected request: ${request.method} ${request.url}`);
    });

    try {
        await withMounted(
            <ApiErrorContext
                value={(error) => {
                    errors.push(error);
                }}
            >
                <AccountSettings />
            </ApiErrorContext>,
            async (output) => {
                const draft = await editName(output);
                // Assert
                expect(requests).toEqual([]);
                await blurDraft(draft, requests);
                // Act
                await act(async () => resolveSave(Response.json(canonicalUser)));
                await expectSavedName(draft);
                // Assert
                expect(requests).toHaveLength(1);
                expect(errors).toEqual([]);
            },
            { path: '/user/settings' }
        );
    } finally {
        resolveSave(Response.json(user));
        transport.mockRestore();
    }
});

function rejectedName() {
    const errors: unknown[] = [];
    const requests: Request[] = [];

    const { promise: saveResponse, resolve: resolveSave } = Promise.withResolvers<Response>();

    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);

        if (request.method === 'PATCH' && new URL(request.url).pathname === '/api/v1/me') {
            requests.push(request);

            return requests.length === 1 ? saveResponse : Response.json({ ...user, name: 'Rejected Owner' });
        }

        throw new Error(`Unexpected request: ${request.method} ${request.url}`);
    });
    return {
        errors,
        requests,
        resolveSave,
        [Symbol.dispose]() {
            resolveSave(Response.json(user));
            transport.mockRestore();
        }
    };
}

async function submitName(output: HTMLElement) {
    const events = userEvent.setup();
    const input = output.querySelector('input');

    if (!input) throw new Error('Username input is missing');
    expect(input.value).toBe('Owner');

    // Act
    await act(async () => {
        await events.clear(input);
        await events.type(input, 'Rejected Owner');
        await events.tab();
    });

    // Assert
    await vi.waitFor(() => expect(input.readOnly).toBe(true));
    return { input, events, output };
}

async function rejectDraft({ input, output }: NameDraft, { errors, resolveSave }: ReturnType<typeof rejectedName>) {
    // Act
    await act(async () => resolveSave(Response.json({ detail: 'Profile could not be saved' }, { status: 500 })));

    // Assert
    await vi.waitFor(() => {
        expect(input.readOnly).toBe(false);
        expect(input.value).toBe('Rejected Owner');
        expect(errors).toHaveLength(1);
    });
    expect(output.querySelector('h1')?.textContent).toBe('Rejected Owner');
    expect(output.querySelector('output')?.textContent).toBe('Owner');
    expect(errors[0]).toMatchObject({ message: 'Profile could not be saved', status: 500 });
}

async function retryDraft({ events, input, output }: NameDraft, { errors, requests }: ReturnType<typeof rejectedName>) {
    // Act
    await act(async () => {
        await events.click(input);
        await events.tab();
    });

    // Assert
    await vi.waitFor(() => {
        expect(requests).toHaveLength(2);
        expect(input.readOnly).toBe(false);
        expect(output.querySelector('output')?.textContent).toBe('Rejected Owner');
    });
    expect(await requests[1]?.clone().json()).toEqual({ name: 'Rejected Owner' });
    expect(input.value).toBe('Rejected Owner');
    expect(errors).toHaveLength(1);
}

it('keeps a failed name draft and saves it successfully on retry', async () => {
    // Arrange
    using session = rejectedName();
    await withMounted(
        <ApiErrorContext
            value={(error) => {
                session.errors.push(error);
            }}
        >
            <AccountSettings />
        </ApiErrorContext>,
        async (output) => {
            const draft = await submitName(output);
            await rejectDraft(draft, session);
            await retryDraft(draft, session);
        },
        { path: '/user/settings' }
    );
});

it.each(['  Owner  ', '   '])('does not save an unchanged or blank name on blur: %j', async (name) => {
    // Arrange
    const errors: unknown[] = [];

    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);

        throw new Error(`Unexpected request: ${request.method} ${request.url}`);
    });

    try {
        await withMounted(
            <ApiErrorContext
                value={(error) => {
                    errors.push(error);
                }}
            >
                <AccountSettings />
            </ApiErrorContext>,
            async (output) => {
                const events = userEvent.setup();
                const input = output.querySelector('input');

                if (!input) throw new Error('Username input is missing');
                expect(input.value).toBe('Owner');

                // Act
                await act(async () => {
                    await events.clear(input);
                    await events.type(input, name);
                    await events.tab();
                });

                // Assert
                expect(transport).not.toHaveBeenCalled();
                expect(output.querySelector('output')?.textContent).toBe('Owner');
                expect(input.readOnly).toBe(false);
                expect(errors).toEqual([]);
            },
            { path: '/user/settings' }
        );
    } finally {
        transport.mockRestore();
    }
});
