<script lang="ts">
    import { api, apiOrigin, read } from '@/lib/api';
    import * as schema from '@/lib/generated/platform-api-v1/zod.gen';
    import Form from '@/site/Form.svelte';
    let { signal, path, complete }: { signal: AbortSignal; path: string; complete?: () => Promise<void> } = $props();
    const base = '/api/v1/auth';
    const register = path === '/auth/register';
    const params = new URLSearchParams(location.search);
    const target = complete ? '_blank' : '_self';
    let status = $state('');
</script>

{#snippet email()}
    <label>
        Email
        <input type="email" autocomplete="email" name="email" required value={params.get('email') ?? ''} />
    </label>
{/snippet}
{#if register || path === '/auth/forgot-password'}
    <h1>
        {register ? 'Create account' : 'Forgot password'}
    </h1>
    <Form
        label={register ? 'Register' : 'Send reset link'}
        submit={async (data) => {
            await api('/api/v1' + path, 'POST', Object.fromEntries(data), signal);
            status = register
                ? 'Check your inbox for the registration link.'
                : 'Check your inbox for a password reset link.';
        }}
    >
        {@render email()}
    </Form>
    <p role="status">{status}</p>
    <a href="/login">Sign in</a>
{:else if path !== '/login'}
    <h1>Page not found</h1>
    <a href="/">Home</a>
{:else}
    <h1>Sign in to LongLink</h1>

    {#if params.get('oauth_error') === '1'}
        <p role="alert">Unable to sign in with this provider.</p>
    {/if}
    <Form
        label="Sign in"
        submit={async (data) => {
            await api(`${base}/password/login`, 'POST', Object.fromEntries(data), signal);
            if (complete) return await complete();
            location.replace('/');
        }}
    >
        {@render email()}
        <label>
            Password
            <input type="password" name="password" autocomplete="current-password" required maxlength="1024" />
        </label>
    </Form>

    {#await read(base + '/oauth', schema.zOAuthAvailability, signal) then available}
        {#each ['github', 'google'] as const as key}
            {#if available[key]}
                <a {target} href={`${apiOrigin}${base}/oauth/${key}`}>
                    Continue with {key === 'github' ? 'GitHub' : 'Google'}
                </a>
            {/if}
        {/each}
    {:catch}{/await}
    <a {target} href="/auth/forgot-password">Forgot password?</a>
    <a {target} href="/auth/register">Create account</a>
{/if}
