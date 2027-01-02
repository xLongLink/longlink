<script lang="ts">
    import { flushSync } from 'svelte';

    import Invitation from '@/site/dialogs/Invitation.svelte';
    import { canAdminister, canMaintain } from '@/site/permissions';
    import type { loadPeople } from '@/site/routes/orgs/people';
    let { members, member, role, path, base, signal }: Awaited<ReturnType<typeof loadPeople>> = $props();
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
    <Invitation invitations={base + '/invitations'} allowAdmin={canAdminister(role)} {signal} {dismiss} />
{/if}
