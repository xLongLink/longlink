// @vitest-environment happy-dom
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import { expect, it, vi } from 'vitest';

import { ApiBoundary } from '@/components/api';
import { ApiErrorContext } from '@/lib/errors';
import Page from '@/platform/routes/auth/forgot-password';

import { referencedElement, withMounted } from '../../../render';
import { observeAnnouncements } from './announcements';

function resetRequest() {
    const payloads: unknown[] = [];
    const errors: unknown[] = [];

    const { promise: response, resolve: completeRequest } = Promise.withResolvers<Response>();

    // Keep the real submission pending to distinguish a confirmed request from an optimistic banner.
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);

        if (request.method !== 'POST' || new URL(request.url).pathname !== '/api/v1/auth/forgot-password') {
            throw new Error(`Unexpected request: ${request.method} ${request.url}`);
        }

        payloads.push(await request.json());

        return response;
    });
    return {
        payloads,
        errors,
        completeRequest,
        [Symbol.dispose]() {
            completeRequest(new Response(null, { status: 204 }));
            transport.mockRestore();
        }
    };
}

function requestForm(output: HTMLElement) {
    const email = output.querySelector<HTMLInputElement>('input[name="email"]');
    const submit = output.querySelector<HTMLButtonElement>('button[type="submit"]');
    const user = userEvent.setup();

    if (!email || !submit) throw new Error('Missing password-reset request form');
    return { email, user, submit, output };
}
type Form = ReturnType<typeof requestForm>;

async function validateEmail({ email, user, submit, output }: Form, payloads: unknown[]) {
    const label = output.querySelector('label');
    expect(label?.textContent).toBe('Email');
    expect(referencedElement(email.getAttribute('aria-labelledby'))).toBe(label);
    expect(email.getAttribute('aria-required')).toBe('true');

    await act(async () => user.click(submit));
    expect(email.getAttribute('aria-invalid')).toBe('true');
    expect(referencedElement(email.getAttribute('aria-describedby'))?.textContent).toBe('Email is required');
    expect(payloads).toEqual([]);
}

async function submitEmail({ email, user, submit, output }: Form, payloads: unknown[]) {
    await act(async () => {
        await user.type(email, 'unknown@example.com');
        await user.click(submit);
    });
    expect(email.getAttribute('aria-invalid')).not.toBe('true');
    expect(email.hasAttribute('aria-describedby')).toBe(false);
    expect(payloads).toEqual([{ email: 'unknown@example.com' }]);
    expect(output.querySelector('form')?.getAttribute('aria-busy')).toBe('true');
    expect(output.textContent).not.toContain('instructions are on the way');
}

async function settle(
    output: HTMLElement,
    status: number,
    { completeRequest, errors }: ReturnType<typeof resetRequest>
) {
    // Only an accepted request may replace the form with the account-neutral confirmation.
    await act(async () =>
        completeRequest(
            status === 204
                ? new Response(null, { status })
                : Response.json({ detail: 'Email service unavailable' }, { status })
        )
    );
    await act(async () => {
        await vi.waitFor(() =>
            expect(
                status === 204
                    ? output.textContent?.includes('instructions are on the way')
                    : output.querySelector('form:not([aria-busy="true"])') !== null
            ).toBe(true)
        );
    });

    expect(output.textContent?.includes('instructions are on the way')).toBe(status === 204);
    expect(output.textContent?.includes('If an account exists for that email')).toBe(status === 204);
    expect(errors).toHaveLength(status === 204 ? 0 : 1);
}

async function checkConfirmation({ output, email }: Form, status: number, announcements: string[]) {
    if (status === 204) {
        await vi.waitFor(() =>
            expect(announcements).toEqual([
                'If an account exists for that email, password reset instructions are on the way.'
            ])
        );
        expect(output.querySelectorAll('[role="status"], [aria-live]')).toHaveLength(1);
    } else {
        expect(announcements).toEqual([]);
        expect(output.querySelector('input[name="email"]')).toBe(email);
        expect(email.value).toBe('unknown@example.com');
    }
}

it.each([204, 503])('only confirms a reset email after a successful response, status %s', async (status) => {
    using request = resetRequest();
    const { errors, payloads } = request;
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
            using banner = observeAnnouncements(output);
            const form = requestForm(output);
            await validateEmail(form, payloads);
            await submitEmail(form, payloads);
            await settle(output, status, request);
            await checkConfirmation(form, status, banner.announcements);
        },
        { path: '/auth/forgot-password' }
    );
});
