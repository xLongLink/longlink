import { expect, test, vi } from 'bun:test';
import { Emitter, Event } from '@/base/common/event.js';
import { DisposableStore, MutableDisposable } from '@/base/common/lifecycle.js';
import { URI } from '@/base/common/uri.js';
import { installRendererDom } from '@web/tests/editor/notebook/rendererDom';

installRendererDom();
vi.stubGlobal('HTMLElement', window.HTMLElement);
vi.stubGlobal('customElements', window.customElements);
vi.stubGlobal('UIEvent', window.UIEvent);

const { NotebookEditor } = await import('@/ui/features/notebook/notebookEditor.js');
const { NotebookEditorInput } = await import('@/workbench/contrib/notebook/common/notebookEditorInput.js');
const { InteractiveEditor } = await import('@/ui/features/interactive/interactiveEditor.js');
const { InteractiveEditorInput } = await import('@/workbench/contrib/interactive/browser/interactiveEditorInput.js');
const { ReplEditor } = await import('@/ui/features/replNotebook/replEditor.js');
const { ReplEditorInput } = await import('@/workbench/contrib/replNotebook/browser/replEditorInput.js');

for (const [Pane, Input] of [
    [NotebookEditor, NotebookEditorInput],
    [InteractiveEditor, InteractiveEditorInput],
    [ReplEditor, ReplEditorInput]
] as const) {
    test(`${Pane.name} saves view state only when its current input closes`, () => {
        // Arrange
        const close = new Emitter<{ editor: object }>();
        const listener = Pane === NotebookEditor ? new DisposableStore() : new MutableDisposable();
        const group = { onWillCloseEditor: close.event, onDidModelChange: Event.None };
        const input = (resource: URI) =>
            Object.create(Input.prototype, {
                resource: { value: resource },
                notebookEditorInput: { value: { resource } }
            });
        const resource = URI.file('/active.ipynb');
        const active = input(resource);
        const background = input(URI.file('/background.ipynb'));
        const widget = { value: { getEditorViewState: () => ({ scrollTop: 42 }) } };
        const saveEditorState = vi.fn();
        const pane = Object.create(Pane.prototype, {
            group: { value: group },
            input: { value: active },
            _groupListener: { value: listener },
            _widget: { value: widget },
            _notebookWidget: { value: widget },
            _codeEditorWidget: { value: { hasModel: () => false, saveViewState: () => null } },
            _editorMemento: { value: { saveEditorState } }
        });
        pane.setVisible(true);

        // Act
        close.fire({ editor: background });
        close.fire({ editor: active });
        listener.dispose();
        close.dispose();

        // Assert
        expect(saveEditorState).toHaveBeenCalledTimes(1);
        expect(saveEditorState).toHaveBeenCalledWith(group, resource, expect.anything());
    });
}
