// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import { noop } from 'es-toolkit';
import { act, useEffect } from 'react';
import { Route, Routes } from 'react-router';
import { expect, it, vi } from 'vitest';

import { ApiProvider } from '@/components/api';
import { AccountProvider } from '@/platform/account';
import Layout from '@/platform/layouts/authenticated';

import { withMounted } from '../../render';
import { user } from '../render';

function ProtectedOrganizations({ onMount }: { onMount: () => void }) {
    useEffect(onMount, [onMount]);

    return <output>Private organizations</output>;
}

function pendingIdentity() {
    const { promise: response, resolve: respond } = Promise.withResolvers<Response>();
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);

        if (new URL(request.url).pathname !== '/api/v1/me') throw new Error(`Unexpected request: ${request.url}`);

        return await response;
    });
    return { transport, respond };
}

function expectAccountLoading(output: HTMLElement) {
    expect(output.querySelector('[role="status"]')).not.toBeNull();
    expect(output.querySelectorAll('main')).toHaveLength(1);
    expect(output.querySelector('nav[aria-label="Section navigation"]')).not.toBeNull();
    expect(output.querySelector('[aria-label="Loading account"] [data-slot="skeleton"]')).not.toBeNull();
    expect(output.textContent).not.toContain(user.name);
}

function identityRefresh() {
    let failure: number | null = null;
    let recovery: Promise<Response> | null = null;
    let requests = 0;

    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);

        if (new URL(request.url).pathname !== '/api/v1/me') throw new Error(`Unexpected request: ${request.url}`);

        requests += 1;

        if (recovery) return await recovery;

        if (failure === null) return Response.json(user);
        return Response.json({ detail: 'Identity unavailable' }, { status: failure });
    });

    return {
        get requests() {
            return requests;
        },
        fail(status: number) {
            failure = status;
        },
        retry(promise: Promise<Response>) {
            recovery = promise;
            failure = null;
        },
        [Symbol.dispose]() {
            transport.mockRestore();
            localStorage.removeItem('longlink:appearance');
        }
    };
}

type Refresh = ReturnType<typeof identityRefresh>;

async function failRefresh(output: HTMLElement, status: number, session: Refresh) {
    await act(async () => {
        await vi.waitFor(() => expect(output.textContent).toContain('Private organizations'));
    });

    // Revalidate through the provider's real cross-tab subscription.
    await act(async () => {
        session.fail(status);
        window.dispatchEvent(new StorageEvent('storage', { key: 'longlink:appearance' }));
    });

    // Distinguish session loss from a recoverable API failure.
    await vi.waitFor(async () => {
        await act(async () => noop());
        expect(output.textContent).toContain(status === 401 ? 'Sign in again' : 'Unable to load your account.');
    });
    expect(output.textContent).not.toContain('Private organizations');
}

async function retryTwice(output: HTMLElement, session: Refresh) {
    const retry = [...output.querySelectorAll('button')].find((button) => button.textContent === 'Retry');

    if (!retry) throw new Error('Expected account recovery');

    // Keep duplicate retries from restarting a pending identity request.
    const previousRequests = session.requests;
    const { promise, resolve: resolveRecovery } = Promise.withResolvers<Response>();
    session.retry(promise);

    await act(async () => {
        retry.click();
        retry.click();
    });
    return { retry, previousRequests, resolveRecovery };
}

async function finishRecovery(
    output: HTMLElement,
    session: Refresh,
    { retry, previousRequests, resolveRecovery }: Awaited<ReturnType<typeof retryTwice>>
) {
    await vi.waitFor(async () => {
        await act(async () => noop());
        expect(session.requests).toBe(previousRequests + 1);
        expect(retry.getAttribute('aria-busy')).toBe('true');
    });
    expect(output.textContent).not.toContain('Private organizations');
    expect(output.textContent).not.toContain('Sign in again');

    // Retry the same observer without returning to the sign-in form.

    await act(async () => {
        resolveRecovery(Response.json(user));
        await vi.waitFor(() => expect(output.textContent).toContain('Private organizations'));
    });
    expect(session.requests).toBe(previousRequests + 1);
}

it('mounts protected content only after the identity request succeeds', async () => {
    // Arrange
    const mounted = vi.fn<() => void>();
    const { transport, respond } = pendingIdentity();

    try {
        // Act
        await withMounted(
            <ApiProvider platformSession>
                <AccountProvider>
                    <Routes>
                        <Route element={<Layout />}>
                            <Route path="/user/organizations" element={<ProtectedOrganizations onMount={mounted} />} />
                        </Route>
                    </Routes>
                </AccountProvider>
            </ApiProvider>,
            async (output) => {
                // Assert
                expectAccountLoading(output);

                expect(mounted).not.toHaveBeenCalled();
                expect(output.querySelector('output')).toBeNull();
                expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe(
                    'noindex, nofollow'
                );

                // Act
                await act(async () => respond(Response.json(user)));

                // Assert
                await vi.waitFor(() => expect(mounted).toHaveBeenCalledOnce());
                expect(output.querySelector('output')?.textContent).toBe('Private organizations');
                expect(output.querySelector('[role="status"]')).toBeNull();
            },
            { path: '/user/organizations' }
        );
    } finally {
        transport.mockRestore();
        localStorage.removeItem('longlink:appearance');
    }
});

it.each([401, 503])(
    'handles an identity refresh failure (%s) without retaining protected content or losing recovery',
    async (status) => {
        // Arrange a valid session before a cross-tab refresh fails.
        using session = identityRefresh();

        await withMounted(
            <ApiProvider platformSession>
                <AccountProvider>
                    <Routes>
                        <Route element={<Layout />}>
                            <Route path="/user/organizations" element={<p>Private organizations</p>} />
                        </Route>
                        <Route path="/login" element={<p>Sign in again</p>} />
                    </Routes>
                </AccountProvider>
            </ApiProvider>,
            async (output) => {
                await failRefresh(output, status, session);

                if (status === 401) {
                    expect(localStorage.getItem('longlink:appearance')).toBeNull();
                } else {
                    expect(localStorage.getItem('longlink:appearance')).toBe(JSON.stringify({ theme: user.theme }));

                    const recovery = await retryTwice(output, session);

                    await finishRecovery(output, session, recovery);
                }
            },
            { path: '/user/organizations' }
        );
    }
);
