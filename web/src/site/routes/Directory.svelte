<script lang="ts">
    import type { listing } from '@/site/routes/administration';
    let { label, prompt, search, go, rows, path, current, icon, index, total }: Awaited<ReturnType<typeof listing>> =
        $props();
</script>

<div class="px-3 leading-8 font-medium">{label}</div>
<form
    class="mx-3 mb-2"
    onsubmit={(event: SubmitEvent) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget as HTMLFormElement);
        go(1, String(data.get('search')).trim());
    }}
>
    <input
        class="w-full rounded border bg-background px-2 py-1"
        type="search"
        name="search"
        aria-label={prompt}
        placeholder={prompt}
        value={search}
    />
</form>
{#each rows as { item, title }}
    <a
        href={`/admin/${path}${location.search}#${item.id}`}
        title={'email' in item ? item.email : title}
        aria-current={item === current?.item ? 'page' : undefined}
    >
        <i class="codicon codicon-{icon}" aria-hidden="true"></i>
        <span class="truncate">{title}</span>
    </a>
{/each}
{#if index > 1 || total > 25}
    <div class="mt-2 flex items-center justify-between">
        <button disabled={index === 1} onclick={() => go(index - 1)}>Previous</button>
        <span>{index}</span>
        <button disabled={index * 25 >= total} onclick={() => go(index + 1)}>Next</button>
    </div>
{/if}
