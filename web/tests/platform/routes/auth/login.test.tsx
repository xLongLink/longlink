// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost","settings":{"navigation":{"disableChildPageNavigation":true}}}
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import { Route, Routes } from 'react-router';
import { expect, it, vi } from 'vitest';

import { ApiBoundary } from '@/components/api';
import { ApiErrorContext } from '@/lib/errors';
import { AccountProvider } from '@/platform/account';
import AccountLayout from '@/platform/layouts/account';
import AuthenticatedLayout from '@/platform/layouts/authenticated';
import BrandLayout from '@/platform/layouts/brand';
import Page from '@/platform/routes/auth/login';
import McpAuthorization from '@/platform/routes/auth/mcp';

import { referencedElement, withMounted } from '../../../render';
import { user } from '../../render';
import { LocationProbe } from './location';

function consent(request: Request, consentRequests: string[]) {
    consentRequests.push(request.url);

    return Response.json({
        expires_in: 2_592_000,
        client_name: 'Review client',
        solutions: [],
        redirect_uri: 'https://client.example/callback'
    });
}

function loginSession() {
    const errors: unknown[] = [];
    const attempts: unknown[] = [];
    let identityReads = 0;
    const consentRequests: string[] = [];

    async function login(request: Request) {
        attempts.push(await request.json());

        return attempts.length === 1
            ? Response.json({ detail: 'Invalid email or password.' }, { status: 400 })
            : new Response(null, { status: 204 });
    }

    function identity() {
        identityReads += 1;

        return attempts.length > 1
            ? Response.json(user)
            : Response.json({ detail: 'Not authenticated' }, { status: 401 });
    }

    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        const path = new URL(request.url).pathname;

        if (path === '/api/v1/me') return identity();
        if (path === '/api/v1/auth/oauth') return Response.json({ google: false, github: false });

        if (path === '/api/v1/mcp/consent' && request.method === 'GET') return consent(request, consentRequests);
        if (path === '/api/v1/auth/password/login' && request.method === 'POST') return await login(request);

        throw new Error(`Unexpected request: ${request.method} ${path}`);
    });
    return {
        errors,
        attempts,
        consentRequests,
        get identityReads() {
            return identityReads;
        },
        [Symbol.dispose]() {
            transport.mockRestore();
        }
    };
}

function signInForm(output: HTMLElement, session: ReturnType<typeof loginSession>) {
    const events = userEvent.setup();
    const email = output.querySelector<HTMLInputElement>('input[name="email"]');
    const password = output.querySelector<HTMLInputElement>('input[name="password"]');
    const submit = output.querySelector<HTMLButtonElement>('button[type="submit"]');

    if (!email || !password || !submit) throw new Error('Expected the sign-in form');
    return {
        output,
        events,
        email,
        password,
        submit,
        session,
        attempts: session.attempts,
        anonymousReads: session.identityReads
    };
}
type Form = ReturnType<typeof signInForm>;

async function focusEmail({ output, email, events, attempts }: Form) {
    const emailLabel = [...output.querySelectorAll('label')].find((label) => label.htmlFor === email.id);

    if (!emailLabel) throw new Error('Expected the email label');
    expect(emailLabel.classList.contains('sr-only')).toBe(false);
    await act(async () => events.click(emailLabel));
    expect(document.activeElement).toBe(email);
    expect(attempts).toEqual([]);
}

async function validatePassword({ output, password, events, submit, attempts }: Form) {
    await act(async () => events.click(submit));
    expect(password.getAttribute('aria-required')).toBe('true');
    expect(password.getAttribute('aria-invalid')).toBe('true');
    expect(referencedElement(password.getAttribute('aria-describedby'))?.textContent).toBe('Password is required');

    await act(async () => {
        const label = output.querySelector(`label[for="${password.id}"]`);
        if (!label) throw new Error('Expected the password label');
        await events.click(label);
        expect(document.activeElement).toBe(password);
        await events.paste('x'.repeat(1025));
        await events.click(submit);
    });
    expect(referencedElement(password.getAttribute('aria-describedby'))?.textContent).toBe(
        'Password cannot exceed 1024 characters'
    );
    expect(attempts).toEqual([]);
}

async function enterDraft({ events, password }: Form) {
    await act(async () => {
        await events.clear(password);
        await events.type(password, 'Wrong-password-123');
    });

    // Revealing and masking the draft must not submit or erase the credentials.
    expect(password.getAttribute('aria-invalid')).not.toBe('true');
    expect(password.hasAttribute('aria-describedby')).toBe(false);
}
async function revealDraft({ events, password, output, attempts }: Form) {
    const reveal = output.querySelector<HTMLButtonElement>('button[aria-label="Show password"]');

    if (!reveal) throw new Error('Expected password visibility control');

    await act(async () => events.click(reveal));
    expect(password.type).toBe('text');
    expect(password.value).toBe('Wrong-password-123');
    expect(reveal.getAttribute('aria-label')).toBe('Hide password');
    expect(attempts).toEqual([]);
    return reveal;
}

async function maskDraft(form: Form) {
    const { events, password, attempts } = form;
    await enterDraft(form);
    const reveal = await revealDraft(form);
    await act(async () => events.keyboard('{Enter}'));
    expect(password.type).toBe('password');
    expect(password.value).toBe('Wrong-password-123');
    expect(reveal.getAttribute('aria-label')).toBe('Show password');
    expect(attempts).toEqual([]);
}

async function rejectDraft({ events, password, submit, output, session: { errors } }: Form) {
    await act(async () => {
        await events.click(submit);
    });

    // Keep the editable form in place and report the backend message once.
    await vi.waitFor(() => expect(errors).toHaveLength(1));
    expect(errors).toEqual([expect.objectContaining({ status: 400, message: 'Invalid email or password.' })]);
    expect(output.textContent).not.toContain('Unable to load this page.');
    expect(output.querySelector('input[name="password"]')).toBe(password);
    expect(output.querySelector<HTMLInputElement>('input[name="email"]')?.value).toBe('owner@example.com');
    expect(password.value).toBe('Wrong-password-123');
}

function expectAnonymous({ session, anonymousReads, output }: Form) {
    expect(session.identityReads).toBe(anonymousReads);
    expect(session.consentRequests).toEqual([]);
    expect(output.textContent).not.toContain('Organizations');
    expect(output.textContent).not.toContain('MCP approval');
}

async function retryLogin(
    { events, password, submit, output, session, anonymousReads, attempts }: Form,
    destination: string,
    content: string
) {
    // Retry with a corrected password and reach the signed-in destination.
    await act(async () => {
        await events.clear(password);
        await events.type(password, ' Correct-password-123 ');
        await events.click(submit);
    });
    await vi.waitFor(() => expect(output.textContent).toContain(content));
    expect(output.querySelector('output')?.textContent).toBe(destination);
    expect(session.consentRequests).toEqual(
        destination.startsWith('/mcp/authorize?')
            ? ['http://localhost/api/v1/mcp/consent?client_id=trusted&state=original']
            : []
    );
    expect(session.identityReads).toBeGreaterThan(anonymousReads);
    expect(attempts).toEqual([
        { email: 'owner@example.com', password: 'Wrong-password-123' },
        { email: 'owner@example.com', password: ' Correct-password-123 ' }
    ]);
    expect(session.errors).toHaveLength(1);
}

it.each([
    { returnTo: 'https://attacker.example/collect', destination: '/user/organizations', content: 'Organizations' },
    {
        returnTo: '/mcp/authorize?client_id=trusted&state=original',
        destination: '/mcp/authorize?client_id=trusted&state=original',
        content: 'Review client requests access to LongLink.'
    }
])(
    'keeps rejected drafts and retries to the permitted destination: $destination',
    async ({ returnTo, destination, content }) => {
        // Arrange
        using session = loginSession();
        await withMounted(
            <ApiErrorContext
                value={(error) => {
                    session.errors.push(error);
                }}
            >
                <LocationProbe />
                <AccountProvider>
                    <ApiBoundary>
                        <Routes>
                            <Route element={<AccountLayout />}>
                                <Route path="/login" element={<Page />} />
                            </Route>
                            <Route element={<BrandLayout />}>
                                <Route path="/mcp/authorize" element={<McpAuthorization />} />
                            </Route>
                            <Route element={<AuthenticatedLayout />}>
                                <Route path="/user/organizations" element={<p>Organizations</p>} />
                            </Route>
                        </Routes>
                    </ApiBoundary>
                </AccountProvider>
            </ApiErrorContext>,
            async (output) => {
                const form = signInForm(output, session);
                await focusEmail(form);
                await validatePassword(form);
                await maskDraft(form);
                await rejectDraft(form);
                expectAnonymous(form);
                await retryLogin(form, destination, content);
            },
            { path: `/login?${new URLSearchParams({ email: ' owner@example.com ', return_to: returnTo })}` }
        );
    }
);
