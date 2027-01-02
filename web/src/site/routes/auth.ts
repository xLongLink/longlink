import { api, ApiError } from '@/lib/api';
import * as schema from '@/lib/generated/platform-api-v1/zod.gen';
import Auth from '@/site/routes/Auth.svelte';
import Verification from '@/site/routes/Verification.svelte';
import { view } from '@/site/view';
const base = '/api/v1/auth';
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
        return view(Verification, { register, signal });
    }
    sessionStorage.removeItem(key);
    return view(Verification, { register, signal, email });
}
export async function auth(path: string, signal: AbortSignal, signedIn: boolean, complete?: () => Promise<void>) {
    if (path === '/auth/verify-email' || path === '/auth/reset-password')
        return await verification(path === '/auth/verify-email', signal);
    if (path === '/login' && signedIn) {
        location.replace('/');
        return;
    }
    return view(Auth, { path, signal, complete });
}
