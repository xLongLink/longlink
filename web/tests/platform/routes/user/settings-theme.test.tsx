// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import { Route, Routes } from 'react-router';
import { expect, it, vi } from 'vitest';

import { ApiBoundary } from '@/components/api';
import { ApiErrorContext } from '@/lib/errors';
import { AccountProvider } from '@/platform/account';
import Authenticated from '@/platform/layouts/authenticated';
import UserLayout from '@/platform/layouts/user';
import Page from '@/platform/routes/user/settings';

import { withMounted } from '../../../render';
import { user } from '../../render';

const appearanceKey = 'longlink:appearance';
const savedAccount = { ...user, theme: 'light' } satisfies typeof user;
function themeSession() {
    let account = user;
    const writes: unknown[] = [];
    const submitted = vi.fn();
    const cached = localStorage.getItem(appearanceKey);
    const { promise: save, resolve: resolveSave } = Promise.withResolvers<Response>();
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);

        if (new URL(request.url).pathname !== '/api/v1/me') throw new Error(`Unexpected request: ${request.url}`);
        if (request.method === 'GET') return Response.json(account);
        if (request.method !== 'PATCH') throw new Error(`Unexpected method: ${request.method}`);
        writes.push(await request.json());

        const response = await save;
        return response.clone();
    });
    async function switchAccount() {
        await act(async () => {
            account = {
                ...savedAccount,
                id: '00000000-0000-4000-8000-000000000003',
                name: 'Another Owner',
                email: 'another@example.com'
            };
            localStorage.setItem(appearanceKey, JSON.stringify({ theme: 'dark' }));
            window.dispatchEvent(new StorageEvent('storage', { key: appearanceKey }));
        });
    }
    return {
        writes,
        submitted,
        resolveSave,
        switchAccount,
        [Symbol.dispose]() {
            resolveSave(Response.json(savedAccount));
            transport.mockRestore();
            if (cached === null) localStorage.removeItem(appearanceKey);
            else localStorage.setItem(appearanceKey, cached);
        }
    };
}

type ThemeSession = ReturnType<typeof themeSession>;

async function selectDark(output: HTMLElement, { writes }: ThemeSession) {
    const events = userEvent.setup();
    await vi.waitFor(() => expect(output.querySelector('#account-name')).not.toBeNull());
    const name = output.querySelector<HTMLInputElement>('#account-name');
    const dark = output.querySelector<HTMLInputElement>('input[aria-label="Dark"]');
    const light = output.querySelector<HTMLInputElement>('input[aria-label="Light"]');

    if (!name || !dark || !light) throw new Error('Expected username and theme settings');
    await act(async () => {
        dark.focus();
        await events.keyboard('{Enter}');
    });
    await vi.waitFor(() => {
        expect(dark.getAttribute('aria-disabled')).toBe('true');
        expect(document.documentElement.dataset.theme).toBe('dark');
    });
    expect(writes).toEqual([{ theme: 'dark' }]);
    return { output, name, dark, light, events };
}

type Controls = Awaited<ReturnType<typeof selectDark>>;

async function editDraft({ events, light, name }: Controls, { writes, submitted }: ThemeSession) {
    await act(async () => {
        await events.keyboard('{Enter} ');
        light.click();
        await events.clear(name);
        await events.type(name, 'Unsaved Owner');
    });
    expect(writes).toHaveLength(1);
    expect(submitted).not.toHaveBeenCalled();
}

async function saveTheme({ name, dark, light, output }: Controls, { resolveSave }: ThemeSession) {
    await act(async () => resolveSave(Response.json(savedAccount)));
    await vi.waitFor(() => {
        expect(dark.getAttribute('aria-disabled')).toBeNull();
        expect(light.checked).toBe(true);
        expect(localStorage.getItem(appearanceKey)).toBe(JSON.stringify({ theme: 'light' }));
    });
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(output.querySelector('#account-name')).toBe(name);
    expect(name.value).toBe('Unsaved Owner');
}

async function switchOwner(output: HTMLElement, session: ThemeSession) {
    await session.switchAccount();
    await vi.waitFor(() => {
        expect(output.querySelector<HTMLInputElement>('#account-name')?.value).toBe('Another Owner');
        expect(output.textContent).toContain('another@example.com');
        expect(localStorage.getItem(appearanceKey)).toBe(JSON.stringify({ theme: 'light' }));
    });
    expect(session.writes).toHaveLength(1);
}

it('saves theme by keyboard without discarding the name draft, then resets the draft for a new account', async () => {
    using session = themeSession();
    await withMounted(
        <ApiErrorContext
            value={(error) => {
                throw error;
            }}
        >
            <AccountProvider>
                <ApiBoundary>
                    <form
                        onSubmit={(event) => {
                            event.preventDefault();
                            session.submitted();
                        }}
                    >
                        <Routes>
                            <Route element={<Authenticated />}>
                                <Route element={<UserLayout />}>
                                    <Route path="/user/settings" element={<Page />} />
                                </Route>
                            </Route>
                        </Routes>
                    </form>
                </ApiBoundary>
            </AccountProvider>
        </ApiErrorContext>,
        async (output) => {
            const controls = await selectDark(output, session);
            await editDraft(controls, session);
            await saveTheme(controls, session);
            await switchOwner(output, session);
        },
        { path: '/user/settings' }
    );
});
