<script lang="ts">
    import { api } from '@/lib/api';
    import { zCurrentUser } from '@/lib/generated/platform-api-v1/zod.gen';
    import Form from '@/site/Form.svelte';

    type User = ReturnType<typeof zCurrentUser.parse>;

    let { user, saved }: { user: User; saved: (user: User) => void } = $props();
    const save = (event: Event) => (event.currentTarget as HTMLLabelElement).closest('form')?.requestSubmit();
</script>

<h2>Account</h2>
<p>{user.email}</p>
<Form
    label="Retry"
    submit={async (data) => {
        const response = await api(
            '/api/v1/me',
            'PATCH',
            { name: String(data.get('name')).trim(), theme: data.get('theme') },
            undefined,
            user.id
        );
        saved(zCurrentUser.parse(await response.json()));
    }}
>
    <label onchange={save}>
        Username
        <input name="name" required maxlength="255" value={user.name} />
    </label>
    <label onchange={save}>
        Appearance
        <select name="theme">
            {#each zCurrentUser.shape.theme.options as theme}
                <option selected={theme === user.theme} value={theme}>
                    {theme}
                </option>
            {/each}
        </select>
    </label>
</Form>
