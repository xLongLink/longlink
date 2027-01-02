<script lang="ts">
    import { getAbortSignal, onDestroy } from 'svelte';

    import { message } from '@/site/forms';
    import { accountLinks, editorsPath, type NavigationGroup } from '@/site/layouts/navigation';
    import Servers from '@/site/layouts/Servers.svelte';
    import { fallbackAvatar, organizationAvatar, type SidebarModel } from '@/site/layouts/sidebar';
    import { people } from '@/site/routes/orgs/people';
    import type { EditorList } from '@/site/workspaces/workspaces';

    let { model, connections }: { model: SidebarModel; connections?: EditorList } = $props();
    let { id, user, groups, organizations } = $derived(model);
    let name = $derived(organizations.find((org) => org.id === id)?.name ?? 'Your account');
    let fallback = $derived(user?.fallbackAvatar ?? fallbackAvatar(user?.name || 'Your account'));
    let { path, hash } = $derived(model.route);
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
    let selected = $derived.by(() => {
        const browsing = path.startsWith('/admin/') && !hash;
        if (path === '/user/organizations') return groups.findIndex((item) => item.kind === 'organizations');
        if (!browsing && window.matchMedia('(max-width: 680px)').matches) return -1;
        const current = groups.findIndex((item) => item.entries.some((entry) => entry.current));
        return current < 0 ? groups.findIndex((item) => item.kind === 'projects') : current;
    });
    let group = $derived(groups[selected]);
    let logout = $state<'idle' | 'pending' | 'failed'>('idle');
    let attempt = $state(0);
    function loadPeople(id: string, account: string, _attempt: number) {
        return people(id, getAbortSignal(), account);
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
    {#each entries as { label, icon, href, current, section }}
        {#if section}
            <h2 class="px-3 leading-8 font-medium not-first:mt-3">{section}</h2>
        {/if}
        <a {href} aria-current={current ? 'page' : undefined}>
            <i aria-hidden="true" class="codicon codicon-{icon}"></i>
            {label}
        </a>
    {/each}
{/snippet}
{#snippet avatar()}
    <span class="editor-avatar rounded-full" aria-hidden="true">
        <img src={fallback} alt="" />

        {#if user?.avatar}
            <img
                src={user.avatar}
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
    {:else}{@render avatar()}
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
    {#each groups as item, index}
        <button
            title={item.label}
            aria-label={item.label}
            aria-expanded={group === item}
            aria-controls="editor-options"
            onclick={() => {
                const entry = item.entries[0];
                if (item.kind === 'organizations' && path !== '/user/organizations') {
                    model.navigate('/user/organizations');
                    return;
                }
                if (item.kind === 'admin' && !entry.current) {
                    model.navigate(entry.href);
                    return;
                }
                selected = selected === index ? -1 : index;
            }}
        >
            <i aria-hidden="true" class="codicon codicon-{item.icon}"></i>
        </button>
    {/each}
    <div class="mt-auto">
        {#if user}
            <button title={user.name} aria-label="Account" popovertarget="editor-account">
                {@render avatar()}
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
                    {@render links(accountLinks(path, user.administrator))}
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
<nav id="editor-options" class="row-start-2 overflow-auto" aria-label="Sidebar options" hidden={!group}>
    {#if group}
        {#if group.kind === 'admin' || (group.kind === 'people' && model.route.panel === 'members')}
            {#if model.directory}
                <div class="contents" {@attach model.directory}></div>
            {:else}
                <p class="px-3 leading-8">
                    {group.label}
                </p>
            {/if}
        {:else if group.kind === 'people' && user}
            {#await loadPeople(id, user.id, attempt)}
                <p class="px-3 leading-8">Loading…</p>
            {:then result}
                <div class="contents" {@attach result.directory}></div>
            {:catch error}
                <p role="alert" class="p-3">
                    {message(error)}
                </p>
                <button onclick={() => attempt++}>Retry</button>
            {/await}
        {:else if group.kind === 'servers'}
            {#key user?.id}
                <Servers href={group.entries[0].href} selected={model.route.server} />
            {/key}
        {:else if group.kind === 'projects'}
            {@const [overview, connect] = group.entries}
            <div class="flex h-8 items-center justify-between font-medium">
                <a aria-label={overview.label} href={overview.href}>{overview.label}</a>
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
            {:else if !connections?.unavailable?.length}
                <p class="px-3 py-2 text-muted-foreground">No open projects</p>
            {/if}
            {#each connections?.unavailable ?? [] as editor}
                <button title="Restore organization access to resume editing" onclick={editor.close}>
                    <i aria-hidden="true" class="codicon codicon-close"></i>
                    <span class="truncate">Close unavailable project: {editor.title}</span>
                </button>
            {/each}
        {:else if group.kind === 'organizations'}
            <div class="flex items-center justify-between pl-3 leading-8 font-medium">
                {group.label}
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
            {#if model.directory}
                <div class="px-3" {@attach model.directory}></div>
            {/if}
        {:else}
            {@render links(group.entries)}
        {/if}
    {/if}
</nav>
