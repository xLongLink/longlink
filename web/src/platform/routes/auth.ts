import { html } from 'lit';
import { until } from 'lit/directives/until.js';

import { api, ApiError, apiOrigin, read } from '@/lib/api';
import * as schema from '@/lib/generated/platform-api-v1/zod.gen';
import { form } from '@/platform/forms';

const base = '/api/v1/auth';
const password = html`<label
    >Password<input type="password" name="password" autocomplete="new-password" required maxlength="1024"
/></label>`;
const login = html`<a href="/login">Sign in</a>`;

async function providers(signal: AbortSignal, target: string) {
    const available = await read(`${base}/oauth`, schema.zOAuthAvailability, signal);
    return (['github', 'google'] as const)
        .filter((key) => available[key])
        .map(
            (key) =>
                html` <a target=${target} href=${`${apiOrigin}${base}/oauth/${key}`}
                    >Continue with ${key === 'github' ? 'GitHub' : 'Google'}</a
                >`
        );
}

async function verification(register: boolean, signal: AbortSignal) {
    const key = register ? 'longlink.registration.token' : 'longlink.password-reset.token';
    const fragment = new URLSearchParams(location.hash.slice(1)).get('token');
    if (fragment) {
        sessionStorage.setItem(key, fragment);
        history.replaceState(null, '', location.pathname + location.search);
    }
    const token = sessionStorage.getItem(key);
    const resource = register ? 'register' : 'reset-password';
    let email = '';
    try {
        const response = token
            ? await api(`${base}/${register ? 'verify' : 'reset-password/verify'}`, 'POST', { token }, signal)
            : await api(`${base}/${resource}/setup`, 'GET', undefined, signal);
        if (register) email = schema.zEmailPayload.parse(await response.json()).email;
    } catch (error) {
        if (!(error instanceof ApiError && error.status === 400)) throw error;
        sessionStorage.removeItem(key);
        return html`<p>This link is invalid or expired.</p>
            <a href=${register ? '/auth/register' : '/auth/forgot-password'}>Request another link</a>`;
    }
    sessionStorage.removeItem(key);
    return html`<h1>${register ? 'Complete registration' : 'Reset password'}</h1>
        ${form(
            html`${
                register
                    ? html`<p>${email}</p>
                          <label>Name<input name="name" autocomplete="name" required maxlength="255" /></label>`
                    : null
            }${password}`,
            async (data) => {
                await api(
                    `${base}/${register ? 'register/complete' : 'reset-password'}`,
                    'POST',
                    Object.fromEntries(data),
                    signal
                );
                location.replace(register ? '/' : '/login');
            },
            register ? 'Create account' : 'Reset password'
        )}${login}`;
}

export async function auth(path: string, signal: AbortSignal, signedIn: boolean, complete?: () => Promise<void>) {
    const params = new URLSearchParams(location.search);
    if (path === '/auth/verify-email' || path === '/auth/reset-password')
        return await verification(path === '/auth/verify-email', signal);
    const email = html`<label
        >Email<input type="email" autocomplete="email" name="email" required .value=${params.get('email') ?? ''}
    /></label>`;
    if (path === '/auth/register' || path === '/auth/forgot-password') {
        const register = path === '/auth/register';
        const status = document.createElement('p');
        status.role = 'status';
        return html`<h1>${register ? 'Create account' : 'Forgot password'}</h1>
            ${form(
                email,
                async (data) => {
                    await api('/api/v1' + path, 'POST', Object.fromEntries(data), signal);
                    status.textContent = register
                        ? 'Check your inbox for the registration link.'
                        : 'Check your inbox for a password reset link.';
                },
                register ? 'Register' : 'Send reset link'
            )}${status}${login}`;
    }
    if (path !== '/login')
        return html`<h1>Page not found</h1>
            <a href="/">Home</a>`;
    const target = complete ? '_blank' : '_self';
    if (signedIn) {
        location.replace('/');
        return;
    }
    return html`<h1>Sign in to LongLink</h1>
        ${params.get('oauth_error') === '1' ? html`<p role="alert">Unable to sign in with this provider.</p>` : null}
        ${form(
            html`${email}<label
                    >Password<input
                        type="password"
                        name="password"
                        autocomplete="current-password"
                        required
                        maxlength="1024"
                /></label>`,
            async (data) => {
                await api(`${base}/password/login`, 'POST', Object.fromEntries(data), signal);
                if (complete) return await complete();
                location.replace('/');
            },
            'Sign in'
        )}
        ${until(providers(signal, target).catch(() => null))}
        <a target=${target} href="/auth/forgot-password">Forgot password?</a
        ><a target=${target} href="/auth/register">Create account</a>`;
}
