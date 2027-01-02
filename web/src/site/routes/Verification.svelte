<script lang="ts">
    import { api } from '@/lib/api';
    import Form from '@/site/Form.svelte';
    let { signal, register, email }: { signal: AbortSignal; register: boolean; email?: string } = $props();
    const base = '/api/v1/auth';
</script>

{#if email === undefined}
    <p>This link is invalid or expired.</p>
    <a href={register ? '/auth/register' : '/auth/forgot-password'}>Request another link</a>
{:else}
    <h1>
        {register ? 'Complete registration' : 'Reset password'}
    </h1>
    <Form
        label={register ? 'Create account' : 'Reset password'}
        submit={async (data) => {
            await api(
                `${base}/${register ? 'register/complete' : 'reset-password'}`,
                'POST',
                Object.fromEntries(data),
                signal
            );
            location.replace(register ? '/' : '/login');
        }}
    >
        {#if register}
            <p>{email}</p>
            <label>
                Name
                <input name="name" autocomplete="name" required maxlength="255" />
            </label>
        {/if}
        <label>
            Password
            <input type="password" name="password" autocomplete="new-password" required maxlength="1024" />
        </label>
    </Form>
    <a href="/login">Sign in</a>
{/if}
