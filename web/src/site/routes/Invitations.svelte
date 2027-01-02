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
    const { refresh } = page;
</script>

{#if invitations.length}
    <h2 class="mt-3 leading-8 font-medium">Invitations</h2>
    {#each invitations as { id, organization, role }}
        <section class="mb-3 flex flex-wrap gap-2">
            <span class="w-full wrap-anywhere">{organization.name} · {role}</span>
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
{/if}
