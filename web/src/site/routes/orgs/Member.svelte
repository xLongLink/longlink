<script lang="ts">
    import { api } from '@/lib/api';
    import Form from '@/site/Form.svelte';
    import { assignableRoleSchema, canManageMember } from '@/site/permissions';
    import type { membership, people } from '@/site/routes/orgs/people';
    import type { Page } from '@/site/routes/settings';
    let {
        page,
        base,
        member,
        organization,
        role,
        leave
    }: {
        page: Page;
        base: string;
        member: Awaited<ReturnType<typeof people>>['member'];
        organization: Awaited<ReturnType<typeof membership>>['organization'];
        role: Awaited<ReturnType<typeof membership>>['role'];
        leave: () => void;
    } = $props();
    const { navigate, user, refresh } = page;
    const roles = assignableRoleSchema.options;
</script>

{#if !member}
    <p>Member not found.</p>
{:else}
    {@const { id: memberId, name, email } = member.user}
    {@const path = base + '/members/' + memberId}
    <h1>{name}</h1>
    <p>{email}</p>
    <section>
        Role: {member.role}

        {#if canManageMember(role, member.role)}
            <Form
                label="Change role"
                submit={async (data) => {
                    const next = assignableRoleSchema.parse(data.get('role'));
                    if (!confirm(`Change ${name} to ${next}?`)) return;
                    await api(path, 'PATCH', { role: next }, undefined, user.id);
                    await refresh();
                }}
            >
                <label>
                    Role
                    <select name="role" required>
                        <option value="">Choose role</option>

                        {#each roles.filter((value) => value !== member.role) as value}
                            <option>{value}</option>
                        {/each}
                    </select>
                </label>
            </Form>
            <Form
                label="Remove member"
                question={`Remove ${name} from ${organization.name}?`}
                submit={async () => {
                    await api(path, 'DELETE', undefined, undefined, user.id);
                    if (user.id === memberId) leave();
                    else navigate(`/orgs/${organization.id}/settings#members`);
                }}
            />
        {/if}
    </section>
{/if}
