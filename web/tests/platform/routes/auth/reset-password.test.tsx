// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import { act } from 'react';
import { Link } from 'react-router';
import { it, expect, vi } from 'vitest';
import { withMounted } from '../../../render';
import { ApiBoundary } from '@/components/api';
import { ApiErrorContext } from '@/lib/errors';
import userEvent from '@testing-library/user-event';
import { observeAnnouncements } from './announcements';
import Page from '@/platform/routes/auth/reset-password';

function resetSession(status: number) {
    const passwords: unknown[] = [];
    const errors: unknown[] = [];
    const { promise: verificationResponse, resolve: resolveVerification } = Promise.withResolvers<Response>();

    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        const path = new URL(request.url).pathname;

        if (request.method === 'GET' && path === '/api/v1/auth/reset-password/setup') {
            return new Response(null, { status: 204 });
        }

        if (request.method === 'POST' && path === '/api/v1/auth/reset-password') {
            passwords.push(await request.json());

            return status === 204 || passwords.length > 1
                ? new Response(null, { status: 204 })
                : Response.json({ detail: 'Expired setup' }, { status });
        }

        if (path === '/api/v1/auth/reset-password/verify') return verificationResponse;

        throw new Error(`Unexpected request: ${request.method} ${path}`);
    });
    return {
        passwords,
        errors,
        resolveVerification,
        [Symbol.dispose]() {
            transport.mockRestore();
        }
    };
}

async function submitPassword(output: HTMLElement) {
    await act(async () => {
        await vi.waitFor(() => expect(output.querySelector('input[type="password"]')).not.toBeNull());
    });
    const password = output.querySelector<HTMLInputElement>('input[type="password"]');
    const submit = output.querySelector<HTMLButtonElement>('button[type="submit"]');
    const events = userEvent.setup();

    if (!password || !submit) throw new Error('Expected admitted password form');

    // Submit real valid credentials through React Hook Form.
    await act(async () => {
        await events.type(password, 'Strong-password-123');
        await events.click(submit);
    });
    return events;
}

async function expectOutcome(
    output: HTMLElement,
    status: number,
    { passwords, errors }: ReturnType<typeof resetSession>
) {
    // Rejected credentials must never expose the success state.
    await act(async () => {
        await vi.waitFor(() =>
            expect(
                output.querySelector(status === 204 ? 'a[href="/login"]' : 'a[href="/auth/forgot-password"]')
            ).not.toBeNull()
        );
    });
    expect(passwords).toEqual([{ password: 'Strong-password-123' }]);
    expect(output.querySelector('input[type="password"]')).toBeNull();
    expect(output.textContent?.includes('Your password has been reset.')).toBe(status === 204);
    expect(output.querySelector('a[href="/login"]') !== null).toBe(status === 204);
    expect(errors).toEqual([]);
}

async function checkAnnouncement(output: HTMLElement, status: number, announcements: string[]) {
    if (status === 204) {
        await vi.waitFor(() => expect(announcements).toEqual(['Your password has been reset. You can now sign in.']));
        expect(
            output.querySelectorAll('.native-auth-banner [role="status"], .native-auth-banner [aria-live]')
        ).toHaveLength(1);
    } else {
        expect(announcements).toEqual([]);
    }
}

async function firstReset(output: HTMLElement, status: number, session: ReturnType<typeof resetSession>) {
    using banner = observeAnnouncements(output);
    const events = await submitPassword(output);
    await expectOutcome(output, status, session);
    await checkAnnouncement(output, status, banner.announcements);
    return events;
}

async function replaceToken(
    output: HTMLElement,
    events: ReturnType<typeof userEvent.setup>,
    { resolveVerification }: ReturnType<typeof resetSession>
) {
    // Act: replace the token without unmounting the route after expiry or completion.
    const replacement = output.querySelector<HTMLAnchorElement>('a[href*="#token="]');
    if (!replacement) throw new Error('Expected replacement link');
    await act(async () => events.click(replacement));
    expect(output.querySelector('input[type="password"]')).toBeNull();
    await act(async () => resolveVerification(new Response(null, { status: 204 })));
}

async function submitReplacement(
    output: HTMLElement,
    events: ReturnType<typeof userEvent.setup>,
    passwords: unknown[]
) {
    // Assert: the new admission owns fresh credentials and can complete.
    const nextPassword = output.querySelector<HTMLInputElement>('input[type="password"]');
    const nextSubmit = output.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (!nextPassword || !nextSubmit) throw new Error('Expected fresh password form');
    expect(nextPassword.value).toBe('');
    await act(async () => {
        await events.type(nextPassword, 'Replacement-password-456');
        await events.click(nextSubmit);
    });
    await vi.waitFor(() => expect(output.querySelector('a[href="/login"]')).not.toBeNull());
    expect(passwords).toEqual([{ password: 'Strong-password-123' }, { password: 'Replacement-password-456' }]);
}

it.each([204, 400])('admits a replacement reset link after submission status %s', async (status) => {
    // Arrange an accepted setup whose credential may expire before submission.
    using session = resetSession(status);
    await withMounted(
        <ApiErrorContext
            value={(error) => {
                session.errors.push(error);
            }}
        >
            <ApiBoundary>
                <Page />
                <Link to="/auth/reset-password#token=replacement-proof">Use replacement link</Link>
            </ApiBoundary>
        </ApiErrorContext>,
        async (output) => {
            const events = await firstReset(output, status, session);
            await replaceToken(output, events, session);
            await submitReplacement(output, events, session.passwords);
        },
        { path: '/auth/reset-password' }
    );
});

function tokenExchange() {
    const storageKey = 'longlink.password-reset.token';
    const originalUrl = window.location.href;
    const originalState: unknown = window.history.state;
    const requests: Request[] = [];
    const errors: unknown[] = [];

    const { promise: verificationResponse, resolve: resolveVerification } = Promise.withResolvers<Response>();

    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        requests.push(request);

        if (request.method === 'POST' && new URL(request.url).pathname === '/api/v1/auth/reset-password/verify') {
            return verificationResponse;
        }

        throw new Error(`Unexpected request: ${request.method} ${request.url}`);
    });
    return {
        storageKey,
        requests,
        errors,
        resolveVerification,
        [Symbol.dispose]() {
            resolveVerification(new Response(null, { status: 204 }));
            transport.mockRestore();
            window.history.replaceState(originalState, '', originalUrl);
            sessionStorage.removeItem(storageKey);
        }
    };
}

it('allows password editing only after the reset token exchange succeeds', async () => {
    // Arrange
    using exchange = tokenExchange();
    const { storageKey, requests, errors, resolveVerification } = exchange;
    // Act
    await withMounted(
        <ApiErrorContext
            value={(error) => {
                errors.push(error);
            }}
        >
            <ApiBoundary>
                <Page />
            </ApiBoundary>
        </ApiErrorContext>,
        async (output) => {
            // Assert
            await vi.waitFor(() => expect(requests).toHaveLength(1));
            expect(requests.map((request) => `${request.method} ${new URL(request.url).pathname}`)).toEqual([
                'POST /api/v1/auth/reset-password/verify'
            ]);
            expect(await requests[0]?.clone().json()).toEqual({ token: 'reset-proof' });
            expect(sessionStorage.getItem(storageKey)).toBe('reset-proof');
            expect(output.querySelector('input[type="password"]')).toBeNull();

            // Act
            await act(async () => resolveVerification(new Response(null, { status: 204 })));

            // Assert
            await vi.waitFor(() => expect(output.querySelector('input[type="password"]')).not.toBeNull());
            expect(sessionStorage.getItem(storageKey)).toBeNull();
            expect(requests).toHaveLength(1);
            expect(errors).toEqual([]);
        },
        { path: '/auth/reset-password#token=reset-proof' }
    );
});
