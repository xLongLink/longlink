<script lang="ts">
    import { getAbortSignal } from 'svelte';

    import { api, read } from '@/lib/api';
    import * as schema from '@/lib/generated/platform-api-v1/zod.gen';
    import Actions from '@/site/dialogs/Actions.svelte';
    import FormDialog from '@/site/dialogs/FormDialog.svelte';
    import Form from '@/site/Form.svelte';
    import { message } from '@/site/forms';
    import { assignableRoleSchema } from '@/site/permissions';
    let {
        invitations,
        allowAdmin,
        signal,
        account,
        dismiss
    }: { invitations: string; allowAdmin: boolean; signal: AbortSignal; account: string; dismiss: () => void } =
        $props();
    const roles = assignableRoleSchema.options.filter((value) => value !== 'admin' || allowAdmin);
    const pending = $derived(
        read(
            invitations,
            schema.zOrganizationInvitationResponse.array(),
            AbortSignal.any([signal, getAbortSignal()]),
            account
        )
    );
</script>

<FormDialog title="Invite member" icon="person-add" {dismiss}>
    {#snippet children(close)}
        <Form
            submit={async (data) => {
                await api(invitations, 'POST', Object.fromEntries(data), undefined, account);
                close();
            }}
        >
            <label>
                Email
                <input name="email" type="email" autofocus required />
            </label>
            <label>
                Role
                <select name="role">
                    {#each roles as value}
                        <option selected={value === 'write'}>{value}</option>
                    {/each}
                </select>
            </label>
            <Actions label="Send invitation" cancel={close} />
        </Form>

        {#await pending then rows}
            {#if rows.length}
                <h2>Pending invitations</h2>
            {/if}

            {#each rows as row}
                <section>
                    {row.email} · {row.role}
                    <Form
                        label="Revoke"
                        question={`Revoke invitation to ${row.email}?`}
                        submit={async () => {
                            await api(`${invitations}/${row.id}`, 'DELETE', undefined, undefined, account);
                            close();
                        }}
                    />
                </section>
            {/each}
        {:catch error}
            <p role="alert">{message(error)}</p>
        {/await}
    {/snippet}
</FormDialog>
