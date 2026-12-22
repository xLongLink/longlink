// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost","settings":{"navigation":{"disableChildPageNavigation":true}}}
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import { Route, Routes } from 'react-router';
import { expect, it, vi } from 'vitest';

import { ApiBoundary, ApiProvider } from '@/components/api';
import { AccountProvider } from '@/platform/account';
import BrandLayout from '@/platform/layouts/brand';
import Page from '@/platform/routes/auth/login';
import Register from '@/platform/routes/auth/register';

import { withMounted } from '../../../render';

function registrationTransport() {
    const registrations: unknown[] = [];

    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        const path = new URL(request.url).pathname;

        if (path === '/api/v1/me') return Response.json({ detail: 'Not authenticated' }, { status: 401 });

        if (path === '/api/v1/auth/oauth') return Response.json({ google: false, github: false });

        if (request.method === 'POST' && path === '/api/v1/auth/register') {
            registrations.push(await request.json());

            return registrations.length === 1
                ? Response.json({ detail: 'Registration temporarily unavailable' }, { status: 503 })
                : new Response(null, { status: 204 });
        }

        throw new Error(`Unexpected request: ${request.method} ${path}`);
    });

    return {
        registrations,
        [Symbol.dispose]() {
            transport.mockRestore();
            localStorage.removeItem('longlink:appearance');
        }
    };
}

async function checkDocs(docs: HTMLAnchorElement) {
    expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex, nofollow');
    expect(document.querySelector('link[rel="canonical"]')).toBeNull();
    expect(docs.target).toBe('_blank');
    expect(docs.rel.split(' ')).toEqual(expect.arrayContaining(['noopener', 'noreferrer']));
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    await act(async () => docs.dispatchEvent(click));
    expect(click.defaultPrevented).toBe(false);
}

function registrationLinks(output: HTMLElement) {
    const register = output.querySelector<HTMLAnchorElement>('a[href^="/auth/register"]');
    const docs = output.querySelector<HTMLAnchorElement>('a[href="/docs/"]');

    if (!register || !docs) throw new Error('Expected registration and documentation links');
    expect(register.getAttribute('href')).toBe('/auth/register?email=next%2Bdraft%40example.com');
    return { register, docs };
}
async function openRegistration(output: HTMLElement) {
    // Editing email updates only the registration handoff, without submitting credentials.
    const events = userEvent.setup();
    const email = output.querySelector<HTMLInputElement>('input[name="email"]');

    if (!email) throw new Error('Expected email field');

    await act(async () => events.type(email, '  next+draft@example.com  '));
    const { register, docs } = registrationLinks(output);
    await checkDocs(docs);
    expect(output.querySelector('input[name="email"]')).toBe(email);

    expect(email.value).toBe('next+draft@example.com');
    await act(async () => events.click(register));
    return { email, events };
}

function registrationForm(output: HTMLElement) {
    const registrationEmail = output.querySelector<HTMLInputElement>('input[name="email"]');
    const submit = output.querySelector<HTMLButtonElement>('button[type="submit"]');
    const signIn = output.querySelector<HTMLAnchorElement>('a[href^="/login?email="]');

    if (!registrationEmail || !submit || !signIn) throw new Error('Expected registration form and return link');
    return { registrationEmail, submit, signIn };
}
async function rejectRegistration(
    output: HTMLElement,
    registrations: unknown[],
    { events, email }: Awaited<ReturnType<typeof openRegistration>>
) {
    const { registrationEmail, submit, signIn } = registrationForm(output);
    expect(registrationEmail.value).toBe(email.value);
    expect(registrations).toEqual([]);

    await act(async () => events.click(submit));
    await vi.waitFor(() => {
        expect(document.body.textContent).toContain('Registration temporarily unavailable');
    });
    expect(document.body.textContent).not.toContain('Check your inbox for the registration link.');
    expect(registrationEmail.value).toBe('next+draft@example.com');
    return { submit, signIn };
}

it('keeps the email through the registration handoff, retries a rejected request, and returns to sign in', async () => {
    using transport = registrationTransport();
    const { registrations } = transport;
    await withMounted(
        <ApiProvider platformSession>
            <AccountProvider>
                <ApiBoundary>
                    <Routes>
                        <Route element={<BrandLayout />}>
                            <Route path="/login" element={<Page />} />
                            <Route path="/auth/register" element={<Register />} />
                        </Route>
                    </Routes>
                </ApiBoundary>
            </AccountProvider>
        </ApiProvider>,
        async (output) => {
            const draft = await openRegistration(output);
            const { email, events } = draft;
            const { submit, signIn } = await rejectRegistration(output, registrations, draft);
            await act(async () => events.click(submit));
            await vi.waitFor(() => {
                const confirmation = [...document.querySelectorAll('[data-sonner-toast]')].find((notification) =>
                    notification.textContent?.includes('Check your inbox for the registration link.')
                );
                expect(confirmation?.closest('[aria-live]')?.getAttribute('aria-live')).toBe('polite');
                expect(confirmation?.closest('[aria-hidden="true"], [inert]')).toBeNull();
            });
            expect(registrations).toEqual([{ email: email.value }, { email: email.value }]);

            await act(async () => events.click(signIn));
            expect(output.querySelector('input[name="password"]')).not.toBeNull();
            expect(output.querySelector<HTMLInputElement>('input[name="email"]')?.value).toBe('next+draft@example.com');
        },
        { path: '/login' }
    );
});
