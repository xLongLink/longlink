import { html, LitElement, type TemplateResult } from 'lit';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';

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

async function preview(file: File, url: string, media: ReturnType<typeof mediaKind>): Promise<TemplateResult> {
    if (media === 'image') return html`<img class="mx-auto max-h-full object-contain" src=${url} alt=${file.name} />`;
    if (media === 'audio') return html`<audio class="mx-auto max-w-full" controls src=${url}></audio>`;
    if (media === 'video') return html`<video class="mx-auto max-h-full max-w-full" controls src=${url}></video>`;
    if (media === 'pdf')
        return html`<object class="size-full" aria-label=${file.name} type="application/pdf" data=${url}>
            Download the PDF to view it on this device.
        </object>`;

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
        return html` ${rows.length > 500 || rows.some((row) => row.length > 100) ? html`<p class="mb-3">Preview limited to 500 rows and 100 columns.</p>` : null}
            <table class="w-full text-left">
                ${rows.slice(0, 500).map(
                    (row) =>
                        html`<tr>
                            ${row.slice(0, 100).map((value) => html`<td class="border px-3 py-2 whitespace-pre">${value}</td>`)}
                        </tr>`
                )}
            </table>`;
    }
    if (text.length <= 100000 && ['md', 'markdown'].includes(extension)) {
        const { default: MarkdownIt } = await import('markdown-it');
        const markdown = new MarkdownIt({ html: false }).disable(['image', 'link', 'autolink', 'reference']);
        return html`<article
            class="settings mx-auto max-w-3xl text-base [&_li]:ml-6 [&_ol]:list-decimal [&_pre]:overflow-auto [&_pre]:bg-muted [&_pre]:p-3 [&_ul]:list-disc"
        >
            ${unsafeHTML(markdown.render(text))}
        </article>`;
    }
    if (text.length <= 100000 && Object.hasOwn(languages, extension)) {
        const { default: highlighter } = await import('highlight.js/lib/common');
        const language = languages[extension];
        if (highlighter.getLanguage(language)) {
            const code = highlighter.highlight(text, { language, ignoreIllegals: true });
            return html`<pre><code>${unsafeHTML(code.value)}</code></pre>`;
        }
    }
    return html`<pre>${text}</pre>`;
}

class DocumentViewer extends LitElement {
    static override properties = { signIn: { attribute: false } };
    declare signIn: () => void;
    private file?: File;
    private url = '';
    private content?: TemplateResult;

    protected override createRenderRoot() {
        return this;
    }

    override disconnectedCallback() {
        this.clear();
        super.disconnectedCallback();
    }

    private clear() {
        if (this.url) URL.revokeObjectURL(this.url);
        this.url = '';
        this.file = undefined;
        this.content = undefined;
        this.requestUpdate();
    }

    private async open(file: File) {
        this.clear();
        this.file = file;
        const media = mediaKind(file.type);
        const url = URL.createObjectURL(media ? file : file.slice(0, file.size, 'application/octet-stream'));
        this.url = url;
        try {
            const content = await preview(file, url, media);
            if (url === this.url) this.content = content;
        } catch (error) {
            if (url === this.url)
                this.content = html`<p role="alert">
                    ${error instanceof Error ? error.message : 'Unable to preview this file.'}
                </p>`;
        }
        this.requestUpdate();
    }

    override render() {
        const choose = () => this.querySelector('input')?.click();
        return html` <main
            class="flex h-full flex-col"
            @dragover=${(event: DragEvent) => event.preventDefault()}
            @drop=${(event: DragEvent) => {
                event.preventDefault();
                const file = event.dataTransfer?.files[0];
                if (file) void this.open(file);
            }}
        >
            <input
                type="file"
                hidden
                aria-label="Choose document"
                @change=${(event: Event) => {
                    const input = event.currentTarget as HTMLInputElement;
                    const file = input.files?.[0];
                    input.value = '';
                    if (file) void this.open(file);
                }}
            />
            <header class="flex flex-wrap items-center gap-3 border-b px-5 py-3">
                <h1 class="min-w-0 flex-1 truncate font-semibold">${this.file?.name ?? 'Document viewer'}</h1>
                ${
                    this.file
                        ? html` <button class="cursor-pointer hover:underline" @click=${choose}>Open file</button>
                              <a class="hover:underline" href=${this.url} download=${this.file.name}>Download</a>
                              <button class="cursor-pointer hover:underline" @click=${this.clear}>Close</button>`
                        : null
                }
                <button class="cursor-pointer rounded border px-3 py-1.5 hover:bg-muted" @click=${this.signIn}>
                    Sign in to connect an IDE
                </button>
            </header>
            ${
                this.file
                    ? html` <section class="min-h-0 flex-1 overflow-auto p-5" aria-label="Read-only preview">
                          ${this.content ?? html`<p role="status">Opening…</p>`}
                      </section>`
                    : html` <div class="m-auto flex max-w-lg flex-col items-center gap-4 p-6 text-center">
                          <i class="codicon codicon-files text-muted-foreground" aria-hidden="true"></i>
                          <h2 class="text-xl font-semibold">Drop a file here to preview it</h2>
                          <p class="text-muted-foreground">
                              View text, code, Markdown, CSV, PDFs, images, audio or video. Files stay on this device.
                          </p>
                          <button
                              class="cursor-pointer rounded bg-primary px-5 py-2 text-primary-foreground"
                              @click=${choose}
                          >
                              Open file
                          </button>
                      </div>`
            }
        </main>`;
    }
}

customElements.define('x-document-viewer', DocumentViewer);
