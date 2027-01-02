<script lang="ts">
    import { onDestroy } from 'svelte';
    let { signIn }: { signIn: () => void } = $props();
    let picker: HTMLInputElement;
    const choose = () => picker.click();
    let file = $state<File>();
    let url = $state('');
    function clear() {
        if (url) URL.revokeObjectURL(url);
        url = '';
        file = undefined;
    }
    onDestroy(clear);
    function open(next: File) {
        clear();
        file = next;
        url = URL.createObjectURL(mediaKind(next.type) ? next : next.slice(0, next.size, 'application/octet-stream'));
    }
    const languages: Record<string, string> = {
        js: 'javascript',
        jsx: 'javascript',
        mjs: 'javascript',
        ts: 'typescript',
        tsx: 'typescript',
        py: 'python',
        rs: 'rust',
        java: 'java',
        css: 'css',
        html: 'xml',
        xml: 'xml',
        json: 'json',
        sh: 'bash',
        sql: 'sql',
        yaml: 'yaml',
        yml: 'yaml'
    };

    function mediaKind(type: string) {
        if (/^image\/(png|jpeg|gif|webp|avif|bmp)$/.test(type)) return 'image';
        if (/^audio\/[\w.+-]+$/.test(type)) return 'audio';
        if (/^video\/[\w.+-]+$/.test(type)) return 'video';
        if (type === 'application/pdf') return 'pdf';
        return undefined;
    }

    async function preview(file: File) {
        if (file.size > 2 * 1024 * 1024) throw new Error('Text previews are limited to 2 MB.');
        const text = await file.text();
        if (text.includes('\0') || text.includes('\uFFFD'))
            throw new Error('Choose a UTF-8 text file or a supported media file.');
        const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
        if (extension === 'csv' || extension === 'tsv') {
            const { parse } = await import('csv-parse/browser/esm/sync');
            const rows: string[][] = parse(text, {
                delimiter: extension === 'csv' ? ',' : '\t',
                to: 501,
                relax_column_count: true
            });
            return { rows };
        }
        if (text.length <= 100000 && ['md', 'markdown'].includes(extension)) {
            const { default: MarkdownIt } = await import('markdown-it');
            const markdown = new MarkdownIt({ html: false }).disable(['image', 'link', 'autolink', 'reference']);
            return { markdown: markdown.render(text) };
        }
        if (text.length <= 100000 && Object.hasOwn(languages, extension)) {
            const { default: highlighter } = await import('highlight.js/lib/common');
            const language = languages[extension];
            if (highlighter.getLanguage(language)) {
                const code = highlighter.highlight(text, { language, ignoreIllegals: true });
                return { code: code.value };
            }
        }
        return { text };
    }
</script>

<main
    class="flex h-full flex-col"
    ondragover={(event: DragEvent) => event.preventDefault()}
    ondrop={(event: DragEvent) => {
        event.preventDefault();
        const file = event.dataTransfer?.files[0];
        if (file) void open(file);
    }}
>
    <input
        bind:this={picker}
        type="file"
        hidden
        aria-label="Choose document"
        onchange={(event: Event) => {
            const input = event.currentTarget as HTMLInputElement;
            const file = input.files?.[0];
            input.value = '';
            if (file) void open(file);
        }}
    />
    <header class="flex flex-wrap items-center gap-3 border-b px-5 py-3">
        <h1 class="min-w-0 flex-1 truncate font-semibold">{file?.name ?? 'Document viewer'}</h1>

        {#if file}
            <button class="cursor-pointer hover:underline" onclick={choose}>Open file</button>
            <a class="hover:underline" href={url} download={file.name}>Download</a>
            <button class="cursor-pointer hover:underline" onclick={clear}>Close</button>
        {/if}
        <button class="cursor-pointer rounded border px-3 py-1.5 hover:bg-muted" onclick={signIn}>
            Sign in to connect an IDE
        </button>
    </header>

    {#if file}
        {@const media = mediaKind(file.type)}
        <section class="min-h-0 flex-1 overflow-auto p-5" aria-label="Read-only preview">
            {#if media === 'image'}
                <img class="mx-auto max-h-full object-contain" src={url} alt={file.name} />
            {:else if media === 'audio'}
                <audio class="mx-auto max-w-full" controls src={url}></audio>
            {:else if media === 'video'}
                <video class="mx-auto max-h-full max-w-full" controls src={url}></video>
            {:else if media === 'pdf'}
                <object class="size-full" aria-label={file.name} type="application/pdf" data={url}>
                    Download the PDF to view it on this device.
                </object>
            {:else}
                {#await preview(file)}
                    <p role="status">Opening…</p>
                {:then result}
                    {#if result.rows}
                        {@const rows = result.rows}

                        {#if rows.length > 500 || rows.some((row) => row.length > 100)}
                            <p class="mb-3">Preview limited to 500 rows and 100 columns.</p>
                        {/if}
                        <table class="w-full text-left">
                            <tbody>
                                {#each rows.slice(0, 500) as row}
                                    <tr>
                                        {#each row.slice(0, 100) as value}
                                            <td class="border px-3 py-2 whitespace-pre">
                                                {value}
                                            </td>
                                        {/each}
                                    </tr>
                                {/each}
                            </tbody>
                        </table>
                    {:else if result.markdown}
                        <article
                            class="settings mx-auto max-w-3xl text-base [&_li]:ml-6 [&_ol]:list-decimal [&_pre]:overflow-auto [&_pre]:bg-muted [&_pre]:p-3 [&_ul]:list-disc"
                        >
                            {@html result.markdown}
                        </article>
                    {:else if result.code}
                        <pre><code>{@html result.code}</code></pre>
                    {:else}
                        <pre>{result.text}</pre>
                    {/if}
                {:catch error}
                    <p role="alert">
                        {error instanceof Error ? error.message : 'Unable to preview this file.'}
                    </p>
                {/await}
            {/if}
        </section>
    {:else}
        <div class="m-auto flex max-w-lg flex-col items-center gap-4 p-6 text-center">
            <i class="codicon codicon-files text-muted-foreground" aria-hidden="true"></i>
            <h2 class="text-xl font-semibold">Drop a file here to preview it</h2>
            <p class="text-muted-foreground">
                View text, code, Markdown, CSV, PDFs, images, audio or video. Files stay on this device.
            </p>
            <button class="cursor-pointer rounded bg-primary px-5 py-2 text-primary-foreground" onclick={choose}>
                Open file
            </button>
        </div>
    {/if}
</main>
