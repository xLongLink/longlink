<script lang="ts">
    import { onDestroy } from 'svelte';

    import { read } from '@/lib/api';
    import { zCurrentUser } from '@/lib/generated/platform-api-v1/zod.gen';
    import TitleBar from '@/site/dialogs/TitleBar.svelte';

    type User = ReturnType<typeof zCurrentUser.parse>;
    let {
        dialog,
        refresh,
        owner
    }: { dialog: HTMLDialogElement; refresh: (user: User) => Promise<void>; owner?: string } = $props();
    let mismatch = $state(false);
    const controller = new AbortController();
    const { signal } = controller;
    onDestroy(() => controller.abort());

    let latestAttempt = 0;
    async function complete() {
        if (!dialog.open) return;
        const attempt = ++latestAttempt;
        const user = await read('/api/v1/me', zCurrentUser, signal);
        if (!dialog.open || attempt !== latestAttempt) return;
        if (owner && owner !== user.id) {
            mismatch = true;
            return;
        }
        dialog.close();
        await refresh(user);
    }

    function ready(body: HTMLElement) {
        body.getElementsByTagName('input')[0]?.focus();
        window.addEventListener('focus', () => void complete().catch(() => {}), { signal });
    }
</script>

<TitleBar title="Account" icon="account" close={() => dialog.requestClose()}>
    <button
        class="ml-auto grid size-8 cursor-pointer place-items-center rounded hover:bg-current/10"
        aria-label="Maximize"
        onclick={(event: MouseEvent) => {
            const maximized = dialog.toggleAttribute('data-maximized');
            (event.currentTarget as HTMLButtonElement).ariaLabel = maximized ? 'Restore' : 'Maximize';
        }}
    >
        <span class="codicon codicon-screen-full group-data-maximized:hidden!"></span>
        <span class="codicon codicon-screen-normal group-[:not([data-maximized])]:hidden!"></span>
    </button>
</TitleBar>
<div class="flex flex-1 overflow-auto p-6">
    <svelte:boundary>
        {#await import('@/site/routes/Auth.svelte') then { default: Auth }}
            <div
                class="settings m-auto w-full max-w-[360px] [&_h1]:text-[26px] [&_input]:bg-[light-dark(#eee,#3c3c3c)]"
                {@attach ready}
            >
                {#if owner}
                    <p role="status">
                        {mismatch ? 'This is a different account.' : 'Your session has expired.'}
                        Sign in with the original account to resume editing. Closing the editors may lose unsaved changes.
                    </p>
                {/if}
                <Auth path="/login" {signal} {complete} />
            </div>
        {/await}
        {#snippet failed()}
            <div class="settings m-auto w-full max-w-[360px]" role="alert">Could not open sign in.</div>
        {/snippet}
    </svelte:boundary>
</div>
