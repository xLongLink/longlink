// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost","settings":{"navigation":{"disableChildPageNavigation":true}}}
import userEvent from '@testing-library/user-event';
import { noop } from 'es-toolkit';
import { act } from 'react';
import { Route, Routes } from 'react-router';
import { expect, it, vi } from 'vitest';

import { ApiBoundary } from '@/components/api';
import { ApiErrorContext } from '@/lib/errors';
import { AccountProvider } from '@/platform/account';
import Page from '@/platform/routes/auth/login';

import { withMounted } from '../../../render';
import { user } from '../../render';
import { LocationProbe } from './location';

function identityRefresh() {
    const errors: unknown[] = [];
    let signedIn = false;
    let refreshFails = true;

    function identity() {
        if (!signedIn) return Response.json({ detail: 'Not authenticated' }, { status: 401 });
        if (refreshFails) return Response.json({ detail: 'Identity temporarily unavailable' }, { status: 503 });

        return Response.json(user);
    }
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        const path = new URL(request.url).pathname;

        if (path === '/api/v1/me') {
            return identity();
        }

        if (path === '/api/v1/auth/oauth') return Response.json({ google: false, github: false });

        if (path === '/api/v1/auth/password/login' && request.method === 'POST') {
            signedIn = true;

            return new Response(null, { status: 204 });
        }

        throw new Error(`Unexpected request: ${request.method} ${path}`);
    });
    return {
        errors,
        recover() {
            refreshFails = false;
        },
        [Symbol.dispose]() {
            transport.mockRestore();
        }
    };
}

async function failRefresh(output: HTMLElement, errors: unknown[]) {
    const events = userEvent.setup();
    const password = output.querySelector<HTMLInputElement>('input[name="password"]');
    const submit = output.querySelector<HTMLButtonElement>('button[type="submit"]');

    if (!password || !submit) throw new Error('Expected the sign-in form');

    // Act
    await act(async () => {
        await events.type(password, 'Correct-password-123');
        await events.click(submit);
    });
    await expectRetained(output, password, errors);
    return { events, submit };
}

async function expectRetained(output: HTMLElement, password: HTMLInputElement, errors: unknown[]) {
    // Assert
    await vi.waitFor(() =>
        expect(errors).toEqual([expect.objectContaining({ status: 503, message: 'Identity temporarily unavailable' })])
    );
    expect(output.querySelector('output')?.textContent).toBe('/login?email=owner%40example.com');
    expect(output.querySelector('input[name="password"]')).toBe(password);
    expect(password.value).toBe('Correct-password-123');
    expect(output.querySelector<HTMLInputElement>('input[name="email"]')?.value).toBe('owner@example.com');
    expect(output.textContent).not.toContain('Organizations');
}

it('reports a failed identity refresh without redirecting and lets the retained sign-in form retry', async () => {
    // Arrange
    using identity = identityRefresh();
    const { errors } = identity;
    await withMounted(
        <ApiErrorContext
            value={(error) => {
                errors.push(error);
            }}
        >
            <LocationProbe />
            <AccountProvider>
                <ApiBoundary>
                    <Routes>
                        <Route path="/login" element={<Page />} />
                        <Route path="/user/organizations" element={<p>Organizations</p>} />
                    </Routes>
                </ApiBoundary>
            </AccountProvider>
        </ApiErrorContext>,
        async (output) => {
            const { events, submit } = await failRefresh(output, errors);
            // Act
            identity.recover();
            await act(async () => events.click(submit));

            // Assert
            await vi.waitFor(() => expect(output.querySelector('output')?.textContent).toBe('/user/organizations'));
            expect(output.textContent).toContain('Organizations');
            expect(errors).toHaveLength(1);
        },
        { path: '/login?email=owner%40example.com' }
    );
});

it('retains the complete MCP approval query when the persistent identity is already authenticated', async () => {
    // Resolve the real identity observer before the sign-in page redirects.
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        const path = new URL(request.url).pathname;

        if (path === '/api/v1/me') return Response.json(user);

        if (path === '/api/v1/auth/oauth') return Response.json({ google: false, github: false });

        throw new Error(`Unexpected request: ${request.method} ${path}`);
    });

    const destination = '/mcp/authorize?client_id=trusted&state=original';

    try {
        await withMounted(
            <ApiErrorContext value={vi.fn<() => void>()}>
                <LocationProbe />
                <AccountProvider>
                    <ApiBoundary>
                        <Routes>
                            <Route path="/login" element={<Page />} />
                            <Route path="/mcp/authorize" element={<p>MCP approval</p>} />
                        </Routes>
                    </ApiBoundary>
                </AccountProvider>
            </ApiErrorContext>,
            async (output) => {
                await vi.waitFor(async () => {
                    await act(async () => noop());
                    expect(output.querySelector('output')?.textContent).toBe(destination);
                });
                expect(output.querySelector('form')).toBeNull();
            },
            { path: `/login?${new URLSearchParams({ return_to: destination })}` }
        );
    } finally {
        transport.mockRestore();
    }
});

async function startOAuth(output: HTMLElement) {
    const events = userEvent.setup();
    const password = output.querySelector<HTMLInputElement>('input[name="password"]');

    if (!password) throw new Error('Expected password field');

    await act(async () => events.type(password, 'Retained-password-123'));

    const google = [...output.querySelectorAll('button')].find(
        (button) => button.textContent === 'Continue with Google'
    );

    if (!google) throw new Error('Expected enabled Google provider');

    expect(output.textContent).not.toContain('Continue with GitHub');
    await act(async () => events.click(google));
    return password;
}

function oauthTransport() {
    return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        const path = new URL(request.url).pathname;

        if (path === '/api/v1/me') return Response.json({ detail: 'Not authenticated' }, { status: 401 });

        if (path === '/api/v1/auth/oauth') return Response.json({ google: true, github: false });

        throw new Error(`Unexpected request: ${request.method} ${path}`);
    });
}

it('uses document navigation for enabled OAuth providers without submitting password drafts', async () => {
    // Keep the real provider query and identity observer; replace only external document navigation and HTTP.
    const errors: unknown[] = [];
    const assign = vi.spyOn(window.location, 'assign').mockReturnValue();

    const transport = oauthTransport();
    const destination = '/mcp/authorize?client_id=trusted&state=original';

    try {
        await withMounted(
            <ApiErrorContext
                value={(error) => {
                    errors.push(error);
                }}
            >
                <AccountProvider>
                    <ApiBoundary>
                        <Page />
                    </ApiBoundary>
                </AccountProvider>
            </ApiErrorContext>,
            async (output) => {
                const password = await startOAuth(output);
                expect(assign).toHaveBeenCalledExactlyOnceWith(
                    `/api/v1/auth/oauth/google?${new URLSearchParams({ return_to: destination })}`
                );
                expect(password.value).toBe('Retained-password-123');
                expect(errors).toEqual([
                    expect.objectContaining({
                        status: 400,
                        message: 'Unable to sign in with this provider. Please try again.'
                    })
                ]);
            },
            { path: `/login?${new URLSearchParams({ oauth_error: '1', return_to: destination })}` }
        );
    } finally {
        transport.mockRestore();
        assign.mockRestore();
    }
});
