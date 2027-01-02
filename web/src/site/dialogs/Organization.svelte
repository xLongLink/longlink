<script lang="ts">
    import { api } from '@/lib/api';
    import { zOrganizationCreate } from '@/lib/generated/platform-api-v1/zod.gen';
    import Actions from '@/site/dialogs/Actions.svelte';
    import FormDialog from '@/site/dialogs/FormDialog.svelte';
    import Form from '@/site/Form.svelte';
    let { account, refresh, dismiss }: { account: string; refresh: () => Promise<void>; dismiss: () => void } =
        $props();
</script>

<FormDialog title="Create organization" icon="organization" {dismiss}>
    {#snippet children(close)}
        <Form
            submit={async (data) => {
                await api(
                    '/api/v1/organizations',
                    'POST',
                    { name: String(data.get('name')).trim() },
                    undefined,
                    account
                );
                close();
                await refresh();
            }}
        >
            <label>
                Name
                <input name="name" autofocus required maxlength={zOrganizationCreate.shape.name.maxLength} />
            </label>
            <Actions label="Create" cancel={close} />
        </Form>
    {/snippet}
</FormDialog>
