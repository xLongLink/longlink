import { html, render } from 'lit';
import { keyed } from 'lit/directives/keyed.js';
import { until } from 'lit/directives/until.js';

import { api, ApiError, apiOrigin, read } from '@/lib/api';
import * as schema from '@/lib/generated/platform-api-v1/zod.gen';
import { form } from '@/platform/forms';

const base = '/api/v1/auth';
const password = html`<label
    >Password<input type="password" name="password" autocomplete="new-password" required maxlength="1024"
/></label>`;
const login = html`<a href="/login">Sign in</a>`;

async function providers(destination: string, signal: AbortSignal, target: string) {
    const available = await read(`${base}/oauth`, schema.zOAuthAvailability, signal);
    return (['github', 'google'] as const)
        .filter((key) => available[key])
        .map(
            (key) =>
                html` <a
                    target=${target}
                    href=${`${apiOrigin}${base}/oauth/${key}?${new URLSearchParams({ return_to: destination })}`}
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

async function consent(params: URLSearchParams, signal: AbortSignal) {
    const path = '/api/v1/mcp/consent';
    const request = await read(`${path}?${params}`, schema.zConsent, signal);
    const organizations = new Map(request.solutions.map((item) => [item.organization_id, item.organization_name]));
    const choices = document.createElement('div');
    function select(event: Event) {
        const id = (event.target as HTMLSelectElement).value;
        render(
            keyed(
                id,
                request.solutions
                    .filter((item) => item.organization_id === id)
                    .map(
                        (item) =>
                            html` <label><input type="checkbox" name="solution" value=${item.id} />${item.name}</label>`
                    )
            ),
            choices
        );
    }
    return html`<h1>Authorize MCP access</h1>
        <p>${request.client_name} requests access for ${Math.round(request.expires_in / 86400)} days.</p>
        <p>Client names are self-reported. Approve only if you recognize this callback:</p>
        <code>${request.redirect_uri}</code> ${form(
            html`<label
                    >Organization<select name="organization" required @change=${select}>
                        <option value="">Choose an organization</option>
                        ${Array.from(organizations, ([id, name]) => html`<option value=${id}>${name}</option>`)}
                    </select></label
                >
                ${choices}${!organizations.size ? html`<p>No Solutions are available.</p>` : null}
                <button name="decision" value="deny" formnovalidate>Deny</button
                ><button name="decision" value="allow">Allow</button>`,
            async (data) => {
                const approve = data.get('decision') === 'allow';
                const ids = data.getAll('solution');
                if (approve && !ids.length) throw new ApiError('Choose at least one Solution.', 400, path);
                const response = await api(
                    path,
                    'POST',
                    {
                        ...Object.fromEntries(params),
                        approve,
                        organization_id: approve ? data.get('organization') : null,
                        solution_ids: approve ? ids : []
                    },
                    signal
                );
                const { url } = schema.zAuthorizationRedirect.parse(await response.json());
                location.assign(url);
            }
        )}`;
}

export async function auth(path: string, signal: AbortSignal, signedIn: boolean, complete?: () => Promise<void>) {
    const params = new URLSearchParams(location.search);
    if (path === '/mcp/authorize') {
        if (signedIn) return await consent(params, signal);
        location.replace(`/login?${new URLSearchParams({ return_to: `/mcp/authorize?${params}` })}`);
        return;
    }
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
    const requested = complete ? null : params.get('return_to');
    const destination = requested?.startsWith('/mcp/authorize?') ? requested : '/';
    if (signedIn) {
        location.replace(destination);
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
                location.replace(destination);
            },
            'Sign in'
        )}
        ${until(providers(destination, signal, target).catch(() => null))}
        <a target=${target} href="/auth/forgot-password">Forgot password?</a
        ><a target=${target} href="/auth/register">Create account</a>`;
}
