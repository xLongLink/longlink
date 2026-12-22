// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

import { ApiBoundary } from '@/components/api';
import { ApiErrorContext } from '@/lib/errors';
import { AccountProvider } from '@/platform/account';
import { AccountLayout } from '@/platform/root';
import Page from '@/platform/routes/auth/verify-email';

import { withMounted } from '../../../render';

const storageKey = 'longlink.registration.token';

beforeEach(() => {
    const originalUrl = window.location.href;
    const originalState: unknown = window.history.state;
    return () => {
        vi.restoreAllMocks();
        window.history.replaceState(originalState, '', originalUrl);
        sessionStorage.removeItem(storageKey);
    };
});

function exchange() {
    const requests: Request[] = [];
    const errors: unknown[] = [];

    const { promise: verificationResponse, resolve: resolveVerification } = Promise.withResolvers<Response>();

    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);

        if (new URL(request.url).pathname === '/api/v1/me') {
            return Response.json({ detail: 'Not authenticated' }, { status: 401 });
        }

        requests.push(request);

        if (request.method === 'POST' && new URL(request.url).pathname === '/api/v1/auth/verify') {
            return verificationResponse;
        }

        throw new Error(`Unexpected request: ${request.method} ${request.url}`);
    });
    return {
        requests,
        errors,
        resolveVerification,
        [Symbol.dispose]() {
            resolveVerification(Response.json({ email: 'new@example.com' }));
            transport.mockRestore();
        }
    };
}

async function withAccount(token: string, errors: unknown[], check: (output: HTMLElement) => Promise<void>) {
    await withMounted(
        <ApiErrorContext
            value={(error) => {
                errors.push(error);
            }}
        >
            <AccountProvider>
                <AccountLayout>
                    <ApiBoundary>
                        <Page />
                    </ApiBoundary>
                </AccountLayout>
            </AccountProvider>
        </ApiErrorContext>,
        check,
        { path: `/auth/verify-email#token=${token}` }
    );
}

async function checkPending(output: HTMLElement, requests: Request[]) {
    // Assert
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    expect(await requests[0]?.clone().json()).toEqual({ token: 'registration-proof' });
    expect(sessionStorage.getItem(storageKey)).toBe('registration-proof');
    expect(output.querySelector('input[name="password"]')).toBeNull();
    expect(output.querySelector('input[name="name"]')).toBeNull();
    expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex, nofollow');
}

async function checkLabels(output: HTMLElement) {
    const events = userEvent.setup();

    for (const name of ['name', 'password']) {
        const input = output.querySelector<HTMLInputElement>(`input[name="${name}"]`);
        const label = [...output.querySelectorAll('label')].find((candidate) => candidate.htmlFor === input?.id);

        if (!input || !label) throw new Error(`Expected the ${name} field and label`);
        expect(label.classList.contains('sr-only')).toBe(false);
        await act(async () => events.click(label));
        expect(document.activeElement).toBe(input);
    }
}

async function checkCredentials(output: HTMLElement, requests: Request[]) {
    // Assert
    await vi.waitFor(() => expect(output.querySelector('input[name="name"]')).not.toBeNull());
    expect(sessionStorage.getItem(storageKey)).toBeNull();
    expect(output.querySelector('input[name="password"]')).not.toBeNull();
    expect(output.querySelector('button[type="submit"]')?.textContent).toBe('Create account');
    expect(requests.map((request) => `${request.method} ${new URL(request.url).pathname}`)).toEqual([
        'POST /api/v1/auth/verify'
    ]);
    await checkLabels(output);
    expect(requests).toHaveLength(1);
}

it('allows account credential entry only after the email proof exchange succeeds', async () => {
    // Arrange
    using proof = exchange();
    await withAccount('registration-proof', proof.errors, async (output) => {
        await checkPending(output, proof.requests);
        // Act
        await act(async () => proof.resolveVerification(Response.json({ email: 'new@example.com' })));
        await checkCredentials(output, proof.requests);
        expect(proof.errors).toEqual([]);
    });
});

async function checkCancellation(path: string, url: string, requests: Request[]) {
    window.history.replaceState(null, '', url);
    await withMounted(
        <ApiErrorContext value={vi.fn<() => void>()}>
            <AccountProvider>
                <ApiBoundary>
                    <Page />
                </ApiBoundary>
            </AccountProvider>
        </ApiErrorContext>,
        async (output) => {
            await vi.waitFor(() => expect(requests).toHaveLength(1));
            const request = requests.at(0);
            if (!request) throw new Error('Expected a verification request');
            expect(request.method).toBe('POST');
            expect(new URL(request.url).pathname).toBe('/api/v1/auth/verify');
            expect(await request.clone().json()).toEqual({ token: 'pending-proof' });
            expect(window.location.href).toBe(url);
            expect(sessionStorage.getItem(storageKey)).toBe('pending-proof');
            expect(output.querySelector('input[name="password"]')).toBeNull();
        },
        { path }
    );
}

it.each([200, 400])('retains pending proof when canceled verification later returns %s', async (status) => {
    // Arrange a delayed exchange with proof recovered from storage.
    const path = '/auth/verify-email?keep=1#section';
    const url = new URL(path, window.location.href).href;
    sessionStorage.setItem(storageKey, 'pending-proof');
    using proof = exchange();
    await checkCancellation(path, url, proof.requests);

    // Neither late acceptance nor rejection can discard the canceled attempt's retry credential.
    expect(proof.requests.at(0)?.signal.aborted).toBe(true);
    await act(async () =>
        proof.resolveVerification(
            status === 200
                ? Response.json({ email: 'new@example.com' })
                : Response.json({ detail: 'Invalid registration token' }, { status })
        )
    );
    expect(sessionStorage.getItem(storageKey)).toBe('pending-proof');
});

function retryExchange(failure: string) {
    const proofs: unknown[] = [];
    const errors: unknown[] = [];
    sessionStorage.setItem(storageKey, 'retry-proof');

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        const path = new URL(request.url).pathname;

        if (path === '/api/v1/me') return Response.json({ detail: 'Not authenticated' }, { status: 401 });

        if (path === '/api/v1/auth/verify' && request.method === 'POST') {
            proofs.push(await request.json());

            if (proofs.length === 1) {
                return failure === 'transport failure'
                    ? Response.json({ detail: 'Unavailable' }, { status: 503 })
                    : Response.json({ email: 'not-an-email' });
            }

            return Response.json({ email: 'new@example.com' });
        }

        throw new Error(`Unexpected request: ${request.method} ${path}`);
    });
    return { proofs, errors };
}

async function retryProof(output: HTMLElement) {
    // A failed exchange must retain proof without admitting credential entry.
    await act(async () => {
        await vi.waitFor(() => expect(output.textContent).toContain('Unable to load this page.'));
    });
    expect(sessionStorage.getItem(storageKey)).toBe('retry-proof');
    expect(output.querySelector('input[name="password"]')).toBeNull();
    const retry = output.querySelector('button');

    if (!retry) throw new Error('Expected verification retry');

    // Retry remounts verification with the retained bearer.
    await act(async () => userEvent.setup().click(retry));
    await act(async () => {
        await vi.waitFor(() => expect(output.querySelector('input[name="name"]')).not.toBeNull());
    });
}

it.each(['transport failure', 'invalid response'])('retains email proof for retry after %s', async (failure) => {
    // Arrange a recoverable failed exchange with no remaining URL credential.
    const { proofs, errors } = retryExchange(failure);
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
            await retryProof(output);
            expect(proofs).toEqual([{ token: 'retry-proof' }, { token: 'retry-proof' }]);
            expect(sessionStorage.getItem(storageKey)).toBeNull();
            expect(errors).toHaveLength(1);
        },
        { path: '/auth/verify-email' }
    );
});

it('withholds account credentials and offers a new link when email proof is rejected', async () => {
    // Arrange
    using proof = exchange();
    const { requests, errors } = proof;
    proof.resolveVerification(Response.json({ detail: 'Invalid registration token' }, { status: 400 }));
    await withAccount('rejected-registration-proof', errors, async (output) => {
        // Assert
        await vi.waitFor(() =>
            expect(output.querySelector('a[href="/auth/register"]')?.textContent).toBe(
                'Request a new registration link'
            )
        );
        expect(output.querySelector('input[name="password"]')).toBeNull();
        expect(output.querySelector('input[name="name"]')).toBeNull();
        expect(sessionStorage.getItem(storageKey)).toBeNull();
        expect(requests.map((request) => `${request.method} ${new URL(request.url).pathname}`)).toEqual([
            'POST /api/v1/auth/verify'
        ]);
        expect(await requests[0]?.clone().json()).toEqual({ token: 'rejected-registration-proof' });
        expect(errors).toEqual([]);
    });
});
