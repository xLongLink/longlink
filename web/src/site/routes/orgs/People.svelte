<script lang="ts">
    import { flushSync } from 'svelte';
    import type { z } from 'zod';

    import type * as schema from '@/lib/generated/platform-api-v1/zod.gen';
    import Invitation from '@/site/dialogs/Invitation.svelte';
    import { canAdminister, canMaintain } from '@/site/permissions';

    type Member = z.output<typeof schema.zOrganizationMemberAccessResponse>;
    type Props = {
        members: Member[];
        member: Member | undefined;
        role: z.output<typeof schema.zOrganizationRoles>;
        path: string;
        base: string;
        signal: AbortSignal;
        account: string;
    };
    let { members, member, role, path, base, signal, account }: Props = $props();
    let inviting = $state(false);
    function invite() {
        if (signal.aborted) return;
        if (inviting) dismiss();
        inviting = true;
    }
    function dismiss() {
        flushSync(() => {
            inviting = false;
        });
    }
</script>

<div class="flex items-center justify-between pl-3 leading-8 font-medium">
    People

    {#if canMaintain(role)}
        <span>
            <button title="Invite member" aria-label="Invite member" aria-haspopup="dialog" onclick={invite}>
                <i class="codicon codicon-add"></i>
            </button>
        </span>
    {/if}
</div>
{#each members as entry}
    {@const { user } = entry}
    <a href={`${path}#members/${user.id}`} aria-current={entry === member ? 'page' : undefined} title={user.email}>
        <i class="codicon codicon-account" aria-hidden="true"></i>
        <span class="truncate">
            {user.name || user.email}
        </span>
    </a>
{/each}
{#if inviting}
    <Invitation invitations={base + '/invitations'} allowAdmin={canAdminister(role)} {signal} {account} {dismiss} />
{/if}
