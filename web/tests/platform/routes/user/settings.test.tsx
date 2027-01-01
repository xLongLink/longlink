// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import { QueryClient } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { mockFetch } from '@web/tests/http';
import { TestAccountProvider, user } from '@web/tests/platform/render';
import { waitForRender, withMounted } from '@web/tests/render';
import { act } from 'react';
import { expect, it } from 'vitest';

import { ApiBoundary } from '@/components/api';
import { ApiErrorContext } from '@/lib/errors';
import { currentUserKey } from '@/lib/react-query';
import Page from '@/platform/routes/user/settings';

function accountSettings() {
    const client = new QueryClient();
    const events = userEvent.setup();
    const errors: unknown[] = [];
    const writes: unknown[] = [];
    const { promise, resolve } = Promise.withResolvers<Response>();
    const transport = mockFetch(async (request, path) => {
        if (request.method !== 'PATCH' || path !== '/api/v1/me') {
            throw new Error(`Unexpected request: ${request.method} ${request.url}`);
        }
        const update = await request.json();
        writes.push(update);
        return writes.length === 1 ? promise : Response.json({ ...user, name: update.name });
    });

    return {
        client,
        errors,
        writes,
        resolve,
        async mount(check: (input: HTMLInputElement, output: HTMLElement) => Promise<void>) {
            await withMounted(
                <ApiErrorContext value={(error) => errors.push(error)}>
                    <TestAccountProvider>
                        <ApiBoundary>
                            <Page />
                        </ApiBoundary>
                    </TestAccountProvider>
                </ApiErrorContext>,
                async (output) => {
                    const input = output.querySelector<HTMLInputElement>('#account-name');
                    if (!input) throw new Error('Username input is missing');
                    await check(input, output);
                },
                { client, path: '/user/settings' }
            );
        },
        async edit(input: HTMLInputElement, name: string) {
            await act(async () => {
                await events.clear(input);
                await events.type(input, name);
            });
        },
        async blur(input: HTMLInputElement) {
            await act(async () => {
                await events.click(input);
                await events.tab();
            });
        },
        [Symbol.dispose]() {
            resolve(Response.json(user));
            transport.mockRestore();
        }
    };
}

it('trims blur saves, locks the pending field, and publishes the canonical account name', async () => {
    // Arrange
    using session = accountSettings();
    const canonical = { ...user, name: 'Canonical Owner' };
    await session.mount(async (input, output) => {
        expect(input.value).toBe('Owner');
        expect(output.textContent).toContain('owner@example.com');

        // Act
        await session.edit(input, '  Updated Owner  ');
        expect(session.writes).toEqual([]);
        await session.blur(input);
        await waitForRender(() => expect(input.readOnly).toBe(true));
        await session.blur(input);

        // Assert
        expect(session.writes).toEqual([{ name: 'Updated Owner' }]);
        expect(session.client.getQueryData(currentUserKey)).toEqual(user);
        await act(async () => session.resolve(Response.json(canonical)));
        await waitForRender(() => {
            expect(input.readOnly).toBe(false);
            expect(input.value).toBe(canonical.name);
        });
        expect(output.querySelector('h1')?.textContent).toBe(canonical.name);
        expect(session.client.getQueryData(currentUserKey)).toEqual(canonical);
        await session.blur(input);
        expect(session.writes).toHaveLength(1);
        expect(session.errors).toEqual([]);
    });
});

it('keeps a failed name draft and saves it successfully on retry', async () => {
    // Arrange
    using session = accountSettings();
    await session.mount(async (input, output) => {
        await session.edit(input, 'Rejected Owner');
        await session.blur(input);
        await waitForRender(() => expect(input.readOnly).toBe(true));

        // Act
        await act(async () =>
            session.resolve(Response.json({ detail: 'Profile could not be saved' }, { status: 500 }))
        );

        // Assert
        await waitForRender(() => expect(input.readOnly).toBe(false));
        expect(input.value).toBe('Rejected Owner');
        expect(output.querySelector('h1')?.textContent).toBe('Rejected Owner');
        expect(session.client.getQueryData(currentUserKey)).toEqual(user);
        expect(session.errors).toMatchObject([{ message: 'Profile could not be saved', status: 500 }]);

        // Act
        await session.blur(input);

        // Assert
        await waitForRender(() => {
            expect(input.readOnly).toBe(false);
            expect(session.client.getQueryData(currentUserKey)).toMatchObject({ name: 'Rejected Owner' });
        });
        expect(session.writes).toEqual([{ name: 'Rejected Owner' }, { name: 'Rejected Owner' }]);
        expect(input.value).toBe('Rejected Owner');
        expect(session.errors).toHaveLength(1);
    });
});

it('follows refreshed account names until the user starts editing', async () => {
    // Arrange
    using session = accountSettings();
    await session.mount(async (input) => {
        // Act
        await act(async () => {
            session.client.setQueryData(currentUserKey, { ...user, name: 'Refreshed Owner' });
        });
        await waitForRender(() => expect(input.value).toBe('Refreshed Owner'));
        await session.blur(input);
        await session.edit(input, 'My draft');
        await act(async () => {
            session.client.setQueryData(currentUserKey, user);
        });

        // Assert
        await waitForRender(() => expect(input.value).toBe('My draft'));
        expect(session.writes).toEqual([]);
    });
});

it.each(['  Owner  ', '   '])('does not save an unchanged or blank name on blur: %j', async (name) => {
    // Arrange
    using session = accountSettings();
    await session.mount(async (input) => {
        // Act
        await session.edit(input, name);
        await session.blur(input);

        // Assert
        expect(session.writes).toEqual([]);
        expect(session.client.getQueryData(currentUserKey)).toEqual(user);
        expect(input.readOnly).toBe(false);
        expect(session.errors).toEqual([]);
    });
});
