import { Codicon } from '@/base/common/codicons.js';
import { MarkdownString } from '@/base/common/htmlContent.js';
import { Disposable, MutableDisposable, toDisposable } from '@/base/common/lifecycle.js';
import { dirname, isEqualOrParent } from '@/base/common/resources.js';
import type { URI } from '@/base/common/uri.js';
import type { ICodeEditor } from '@/editor/browser/editorBrowser.js';
import { EditorAction2, EditorContributionInstantiation, registerEditorContribution } from '@/editor/browser/editorExtensions.js';
import { MenuId, registerAction2 } from '@/platform/actions/common/actions.js';
import { ContextKeyExpr } from '@/platform/contextkey/common/contextkey.js';
import type { ServicesAccessor } from '@/platform/instantiation/common/instantiation.js';
import { IMarkdownRendererService } from '@/platform/markdown/browser/markdownRenderer.js';
import { ResourceContextKey } from '@/workbench/common/contextkeys.js';
import { IEditorService } from '@/workbench/services/editor/common/editorService.js';
import { previewHtml } from '@/workbench/browser/sampleHtml.js';
import '@/ui/workbench/media/samplePreview.css';

export function registerSamplePreview(readme: URI, index: URI, signIn: { id: string; handler(): void }) {
    const id = 'longlink.samplePreview';
    class SamplePreview extends Disposable {
        private readonly preview = this._register(new MutableDisposable());

        constructor(
            private readonly editor: ICodeEditor,
            @IEditorService private readonly editors: IEditorService,
            @IMarkdownRendererService private readonly renderer: IMarkdownRendererService
        ) {
            super();
            this._register(editor.onDidChangeModel(() => this.update()));
            this.update();
        }

        update(toggle = false) {
            const visible = !!this.preview.value;
            this.preview.clear();
            const model = this.editor.getModel();
            const source = this.editor.getDomNode();
            if (!source || !model) return;
            const html = model.uri.toString() === index.toString();
            if (!html && model.uri.toString() !== readme.toString()) return;
            if (toggle && visible) {
                this.editor.focus();
                return;
            }
            if (html) {
                this.preview.value = previewHtml(source, model.getValue(), index, signIn, this.editors);
                return;
            }
            const markdown = new MarkdownString(model.getValue(), {
                isTrusted: { enabledCommands: [signIn.id] }
            });
            markdown.baseUri = model.uri;
            const rendered = this.renderer.render(markdown, {
                sanitizerConfig: {
                    allowedMediaSchemes: { augment: [readme.scheme] },
                    remoteImageIsAllowed: uri => isEqualOrParent(uri, dirname(readme))
                }
            });
            const article = rendered.element;
            article.classList.add('sample-preview');
            article.tabIndex = 0;
            source.after(article);
            this.preview.value = toDisposable(() => {
                article.remove();
                rendered.dispose();
            });
            if (toggle) article.focus();
        }
    }

    registerEditorContribution(id, SamplePreview, EditorContributionInstantiation.Eager);
    registerAction2(class extends EditorAction2 {
        constructor() {
            super({
                id: 'longlink.toggleSamplePreview',
                title: 'Toggle Preview',
                icon: Codicon.openPreview,
                menu: {
                    id: MenuId.EditorTitle,
                    group: 'navigation',
                    order: 0,
                    when: ContextKeyExpr.or(
                        ResourceContextKey.Resource.isEqualTo(readme.toString()),
                        ResourceContextKey.Resource.isEqualTo(index.toString())
                    )
                }
            });
        }

        runEditorCommand(_accessor: ServicesAccessor, editor: ICodeEditor) {
            editor.getContribution<SamplePreview>(id)?.update(true);
        }
    });
}
