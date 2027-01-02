<script lang="ts">
    import { getAbortSignal, onDestroy } from 'svelte';

    import { message } from '@/site/forms';
    import { accountLinks, editorsPath } from '@/site/layouts/navigation';
    import Servers from '@/site/layouts/Servers.svelte';
    import { fallbackAvatar, organizationAvatar, type SidebarModel } from '@/site/layouts/sidebar';
    import { people } from '@/site/routes/orgs/people';
    import type { EditorList } from '@/site/workspaces/workspaces';
    import type { NavigationGroup } from '@/workbench/browser/session';

    let { model, connections }: { model: SidebarModel; connections?: EditorList } = $props();
    let { id, user, groups, organizations } = $derived(model);
    let name = $derived(organizations.find((org) => org.id === id)?.name ?? 'Your account');
    let path = $derived(new URL(model.href).pathname);
    let menu: HTMLElement;
    let editorSettings: (() => void) | undefined;
    const dismissMenu = () => menu?.hidePopover();
    onDestroy(() => window.removeEventListener('blur', dismissMenu));
    export function showMenu(settings: () => void) {
        if (!menu) return;
        editorSettings = settings;
        menu.showPopover();
        menu.querySelector('a')?.focus();
        window.addEventListener('blur', dismissMenu);
    }
    let open = $derived.by(() => {
        const url = new URL(model.href);
        const browsing = url.pathname.startsWith('/admin/') && !url.hash;
        return !browsing && window.matchMedia('(max-width: 680px)').matches
            ? ''
            : url.pathname === '/user/organizations'
              ? 'Organizations'
              : (model.groups.find((group) => group.entries.some((entry) => entry.current))?.label ?? 'Projects');
    });
    let active = $derived(groups.find((group) => group.label === open));
    let logout = $state<'idle' | 'pending' | 'failed'>('idle');
    let attempt = $state(0);
    function loadPeople(id: string, _attempt: number) {
        return people(id, getAbortSignal());
    }
    function switchOrganization(event: Event) {
        const select = event.currentTarget as HTMLSelectElement;
        model.navigate(editorsPath(select.value));
    }

    async function signOut() {
        if (logout === 'pending') return;
        logout = 'pending';

        try {
            await model.signOut();
            logout = 'idle';
        } catch {
            logout = 'failed';
        }
    }
</script>

{#snippet links(entries: NavigationGroup['entries'])}
    {#each entries as { label, icon, href, current }}
        <a {href} aria-current={current ? 'page' : undefined}>
            <i aria-hidden="true" class="codicon codicon-{icon}"></i>
            {label}
        </a>
    {/each}
{/snippet}
{#snippet avatar(name: string, src?: string)}
    <span class="editor-avatar rounded-full" aria-hidden="true">
        <img src={fallbackAvatar(name)} alt="" />

        {#if src && /^https?:\/\//i.test(src)}
            <img
                {src}
                alt=""
                referrerpolicy="no-referrer"
                onerror={(event: Event) => ((event.currentTarget as HTMLImageElement).hidden = true)}
                onload={(event: Event) => ((event.currentTarget as HTMLImageElement).hidden = false)}
            />
        {/if}
    </span>
{/snippet}
{#snippet orgAvatar(name: string)}
    <span class="editor-avatar rounded-[6px]">
        <img src={organizationAvatar(name)} alt="" />
    </span>
{/snippet}
{#snippet switcherAvatar(id: string, name: string)}
    {#if id}{@render orgAvatar(name)}
    {:else}{@render avatar(user?.name || name, user?.avatar)}
    {/if}
{/snippet}
{#if !path.startsWith('/admin/')}
    <label
        class="relative col-span-full flex h-[64px] items-center gap-2 overflow-hidden border-b px-[16px]"
        title={name}
    >
        {@render switcherAvatar(id, name)}
        <span class="min-w-0 flex-1">
            <span class="block truncate">{name}</span>
            <small class="block text-xs text-muted-foreground">{id ? 'Organization' : 'Personal'}</small>
        </span>

        {#if user}
            <svg
                aria-hidden="true"
                width="16"
                height="16"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linecap="round"
                stroke-linejoin="round"
            >
                <path d="m5 6 3-3 3 3m-6 4 3 3 3-3" />
            </svg>
        {/if}
        <select
            class="absolute inset-0 size-full cursor-pointer opacity-0 disabled:cursor-default"
            aria-label="Switch organization"
            disabled={!user}
            onchange={switchOrganization}
        >
            {#each organizations as org}
                <option value={org.id} selected={org.id === id}>
                    {@render switcherAvatar(org.id, org.name)}
                    <span class="truncate">{org.name}</span>
                </option>
            {/each}
        </select>
    </label>
{/if}
<nav aria-label="Activity bar" class="editor-activities row-start-2 flex min-h-0 flex-col overflow-auto">
    {#each groups as { label, icon, entries }}
        <button
            title={label}
            aria-label={label}
            aria-expanded={open === label}
            aria-controls="editor-options"
            onclick={() => {
                const entry = entries[0];
                if (entry?.href.startsWith('/admin/') && !entry.current) {
                    model.navigate(entry.href);
                    return;
                }
                open = open === label ? '' : label;
            }}
        >
            <i aria-hidden="true" class="codicon codicon-{icon}"></i>
        </button>
    {/each}
    <div class="mt-auto">
        {#if user}
            <button title={user.name} aria-label="Account" popovertarget="editor-account">
                {@render avatar(user.name, user.avatar)}
            </button>
            <div
                bind:this={menu}
                id="editor-account"
                popover
                class="rounded-md border bg-popover p-1 text-popover-foreground shadow-lg"
                onbeforetoggle={(event: ToggleEvent) => {
                    if (event.newState === 'closed') {
                        editorSettings = undefined;
                        window.removeEventListener('blur', dismissMenu);
                    }
                }}
            >
                <div class="mb-1 border-b px-3 py-2">
                    <div class="truncate font-medium">{user.name}</div>
                    <div class="truncate text-xs text-muted-foreground">{user.email}</div>
                </div>
                <div class="mb-1 border-b pb-1">
                    {@render links(accountLinks(new URL(model.href).pathname, user.administrator))}
                    <button
                        onclick={(event: MouseEvent) => {
                            const settings = editorSettings;
                            (event.currentTarget as HTMLElement).closest<HTMLElement>('[popover]')?.hidePopover();
                            model.settings(settings);
                        }}
                    >
                        <i aria-hidden="true" class="codicon codicon-settings-gear"></i>
                        Settings
                    </button>
                </div>

                {#if logout === 'failed'}
                    <p role="alert" class="px-3 text-destructive">Sign out failed. Please try again.</p>
                {/if}
                <button disabled={logout === 'pending'} onclick={signOut}>
                    <i aria-hidden="true" class="codicon codicon-sign-out"></i>
                    {logout === 'pending' ? 'Signing out…' : logout === 'failed' ? 'Retry sign out' : 'Sign out'}
                </button>
            </div>
        {:else}
            <button aria-label="Sign in" title="Sign in" onclick={model.signIn}>
                <i aria-hidden="true" class="codicon codicon-account"></i>
            </button>
        {/if}
    </div>
</nav>
<nav id="editor-options" class="row-start-2 overflow-auto" aria-label="Sidebar options" hidden={!active}>
    {#if active}
        {@const group = active}
        {#if group.entries[0]?.href.startsWith('/admin/') || (group.label === 'People' && group.entries[0].current)}
            {#if model.directory}
                <div class="contents" {@attach model.directory}></div>
            {:else}
                <p class="px-3 leading-8">
                    {group.label}
                </p>
            {/if}
        {:else if group.label === 'People'}
            {#await loadPeople(id, attempt)}
                <p class="px-3 leading-8">Loading…</p>
            {:then result}
                <div class="contents" {@attach result.directory}></div>
            {:catch error}
                <p role="alert" class="p-3">
                    {message(error)}
                </p>
                <button onclick={() => attempt++}>Retry</button>
            {/await}
        {:else if group.label === 'Servers'}
            {#key user?.id}
                <Servers href={group.entries[0].href} />
            {/key}
        {:else if group.label === 'Projects'}
            {@const [overview, connect] = group.entries}
            <div class="flex h-8 items-center justify-between font-medium">
                <a aria-label={overview.label} href={overview.href}>Projects</a>
                <span>
                    <a title={connect.label} aria-label={connect.label} href={connect.href}>
                        <i class="codicon codicon-add" aria-hidden="true"></i>
                    </a>
                </span>
            </div>

            {#if connections?.editors.length}
                {#each connections?.editors ?? [] as { name, origin, online }}
                    <button
                        title={origin}
                        aria-label={`${name} ${new URL(origin).host} ${online ? 'Connected' : 'Offline'}`}
                        onclick={() => connections?.select(origin)}
                    >
                        <i aria-hidden="true" class="codicon codicon-{online === false ? 'debug-disconnect' : 'folder'}"
                        ></i>
                        <span class="truncate">{name}</span>
                    </button>
                {/each}
            {:else}
                <p class="px-3 py-2 text-muted-foreground">No open projects</p>
            {/if}
        {:else if group.label === 'Organizations'}
            <div class="flex items-center justify-between pl-3 leading-8 font-medium">
                Organizations
                <span>
                    <button
                        title="Create organization"
                        aria-label="Create organization"
                        onclick={model.createOrganization}
                    >
                        <i class="codicon codicon-add" aria-hidden="true"></i>
                    </button>
                </span>
            </div>

            {#if group.entries.length}
                {#each group.entries as { label, href }}
                    <a class="organization-row" {href}>
                        {@render orgAvatar(label)}
                        <span class="truncate">{label}</span>
                    </a>
                {/each}
            {:else}
                <p class="px-3 py-2 text-muted-foreground">No organizations</p>
            {/if}
        {:else}
            <div class="px-3 leading-8 font-medium">{group.label}</div>
            {@render links(group.entries)}
        {/if}
    {/if}
</nav>
