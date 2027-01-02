<script lang="ts">
    import { api } from '@/lib/api';
    import Form from '@/site/Form.svelte';
    import type { membership } from '@/site/routes/orgs/people';
    let {
        organization,
        role,
        base,
        owner,
        leave
    }: {
        organization: Awaited<ReturnType<typeof membership>>['organization'];
        role: Awaited<ReturnType<typeof membership>>['role'];
        base: string;
        owner: boolean;
        leave: () => void;
    } = $props();
</script>

<h1>General</h1>
<p>{organization.name} · {role}</p>
{#if owner}
    <h2>Danger zone</h2>
    <Form
        label="Delete organization"
        question={`Permanently delete ${organization.name} and its data?`}
        submit={async () => {
            await api(base, 'DELETE');
            leave();
        }}
    />
{/if}
