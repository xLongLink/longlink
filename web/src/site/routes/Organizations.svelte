<script lang="ts">
    import { api } from '@/lib/api';
    import * as schema from '@/lib/generated/platform-api-v1/zod.gen';
    import Form from '@/site/Form.svelte';
    import type { Page } from '@/site/routes/settings';
    let {
        page,
        path,
        invitations
    }: { page: Page; path: string; invitations: ReturnType<typeof schema.zUserOrganizationInvitation.parse>[] } =
        $props();
    const { organizations, createOrganization, refresh } = page;
</script>

<h1>Organizations</h1>
<button onclick={createOrganization}>Create organization</button>
{#each organizations as org}
    <a href={`/orgs/${org.id}/settings`}>{org.name}</a>
{/each}
<h2>Invitations</h2>
{#if invitations.length}
    {#each invitations as { id, organization, role }}
        <section>
            {organization.name} · {role}
            <Form
                label="Accept"
                question={`Join ${organization.name}?`}
                submit={async () => {
                    await api(`${path}/${id}/accept`, 'POST', undefined, undefined, page.user.id);
                    await refresh('account');
                }}
            />
            <Form
                label="Decline"
                question={`Decline the invitation to ${organization.name}?`}
                submit={async () => {
                    await api(`${path}/${id}`, 'DELETE', undefined, undefined, page.user.id);
                    await refresh();
                }}
            />
        </section>
    {/each}
{:else}{'No invitations.'}
{/if}
