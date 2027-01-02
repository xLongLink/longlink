import { html, type TemplateResult } from 'lit';
import { type Ref, ref } from 'lit/directives/ref.js';

export function titleBar(title: string, icon: string, close: () => void, controls?: TemplateResult) {
    return html`<header
        class="flex h-[33px] shrink-0 items-center gap-2 bg-[light-dark(#e8e8e8,#505050)] pr-2 pl-4 text-xs font-semibold"
    >
        <i class="codicon codicon-${icon}" aria-hidden="true"></i>
        <span class="flex-1">${title}</span>
        ${controls}
        <button
            class="grid size-8 cursor-pointer place-items-center rounded hover:bg-current/10"
            aria-label="Close"
            @click=${close}
        >
            <i class="codicon codicon-close" aria-hidden="true"></i>
        </button>
    </header>`;
}

export function actions(label: string, cancel: () => void, pending = false) {
    return html`<div class="flex justify-end gap-2">
        <button
            class="cursor-pointer rounded border bg-transparent px-3 py-2 text-inherit hover:bg-muted"
            type="button"
            @click=${cancel}
        >
            Cancel
        </button>
        <button
            class="cursor-pointer rounded bg-primary px-3 py-2 text-primary-foreground disabled:opacity-60"
            type="submit"
            ?disabled=${pending}
        >
            ${label}
        </button>
    </div>`;
}

export function formDialog(dialog: Ref<HTMLDialogElement>, title: string, icon: string, content: TemplateResult) {
    function reset() {
        const form = dialog.value?.querySelector('form');
        form?.reset();
        const alert = form?.querySelector('[role=alert]');
        if (alert) alert.textContent = '';
    }
    return html`<dialog
        ${ref(dialog)}
        aria-label=${title}
        @close=${reset}
        class="m-auto w-[min(390px,94vw)] overflow-auto rounded-lg border bg-background text-inherit shadow-xl"
    >
        ${titleBar(title, icon, () => dialog.value?.close())}
        <div class="settings p-6">${content}</div>
    </dialog>`;
}
