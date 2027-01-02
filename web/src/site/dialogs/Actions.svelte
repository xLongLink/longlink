<script lang="ts">
    let { label, cancel }: { label: string; cancel: () => void } = $props();
</script>

<div class="flex justify-end gap-2">
    <button
        class="cursor-pointer rounded border bg-transparent px-3 py-2 text-inherit hover:bg-muted"
        type="button"
        onclick={cancel}
    >
        Cancel
    </button>
    <button
        class="cursor-pointer rounded bg-primary px-3 py-2 text-primary-foreground disabled:opacity-60"
        type="submit"
    >
        {label}
    </button>
</div>
