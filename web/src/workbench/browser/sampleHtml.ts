import { DisposableStore, toDisposable } from '@/base/common/lifecycle.js';
import { FileAccess } from '@/base/common/network.js';
import { dirname, isEqualOrParent, resolvePath } from '@/base/common/resources.js';
import type { URI } from '@/base/common/uri.js';
import type { IEditorService } from '@/workbench/services/editor/common/editorService.js';

export function previewHtml(
    source: HTMLElement,
    html: string,
    index: URI,
    signIn: { id: string; handler(): void },
    editors: IEditorService
) {
    const folder = dirname(index);
    const resources = new DisposableStore();
    const frame = document.createElement('iframe');
    frame.className = 'sample-html';
    frame.title = 'HTML preview';
    frame.sandbox.add('allow-same-origin');
    frame.srcdoc = `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src blob: data:; base-uri 'none'">${html}`;
    frame.onload = () => {
        const page = frame.contentDocument;
        if (!page) return;
        page.addEventListener('click', event => {
            const link = (event.target as Element).closest('a');
            const href = link?.getAttribute('href');
            if (!href) return;
            event.preventDefault();
            if (href === `command:${signIn.id}`) return signIn.handler();
            if (href.startsWith('#')) return page.getElementById(href.slice(1))?.scrollIntoView();
            if (href.startsWith('./')) {
                const resource = resolvePath(folder, href);
                if (isEqualOrParent(resource, folder)) void editors.openEditor({ resource });
            }
        });
        for (const image of page.images) {
            const path = image.getAttribute('src');
            if (!path?.startsWith('./')) continue;
            const resource = resolvePath(folder, path);
            if (!isEqualOrParent(resource, folder)) continue;
            void FileAccess.resolveBrowserUri(resource)?.then(ref => {
                if (resources.isDisposed) return ref.dispose();
                resources.add(ref);
                image.src = ref.object.toString(true);
            }, () => image.removeAttribute('src'));
        }
    };
    source.after(frame);
    resources.add(toDisposable(() => frame.remove()));
    return resources;
}
