import { afterEach, expect, test, vi } from 'bun:test';
import { DisposableStore } from '@/base/common/lifecycle.js';
import { URI } from '@/base/common/uri.js';
import { installRendererDom } from '@web/tests/editor/notebook/rendererDom';

installRendererDom();
vi.stubGlobal('HTMLElement', window.HTMLElement);
vi.stubGlobal('customElements', window.customElements);
vi.stubGlobal('UIEvent', window.UIEvent);
vi.stubGlobal('MouseEvent', window.MouseEvent);

const { EditorMemento } = await import('@/ui/workbench/parts/editor/editorPane.js');
const { TestEditorGroupsService, TestEditorGroupView, TestEditorInput, TestTextResourceConfigurationService } =
    await import('@web/tests/editor/workbench/browser/workbenchTestServices.js');

const disposables = new DisposableStore();
afterEach(() => disposables.clear());

function createMemento() {
    const group = new TestEditorGroupView(0);
    const other = new TestEditorGroupView(1);
    const groups = new TestEditorGroupsService([group, other]);
    const memento = disposables.add(
        new EditorMemento('id', 'key', { line: 0 }, 3, groups, new TestTextResourceConfigurationService())
    );
    const resource = URI.file('/A');
    const input = disposables.add(new TestEditorInput(resource, 'test'));
    memento.saveEditorState(group, input, { line: 1 });
    return { group, other, memento, resource, input };
}

test('EditorMemento detaches the old input when its last group is cleared', () => {
    // Arrange
    const { group, other, memento, resource, input } = createMemento();

    // Act
    memento.clearEditorState(input, group);
    memento.saveEditorState(other, resource, { line: 2 });
    input.dispose();

    // Assert
    expect(memento.loadEditorState(other, resource)).toEqual({ line: 2 });
});

test('EditorMemento cleans up the remaining group exactly once after another group is cleared', () => {
    // Arrange
    const { group, other, memento, resource, input } = createMemento();
    memento.saveEditorState(other, input, { line: 2 });
    disposables.add(input.onWillDispose(() => memento.saveEditorState(group, resource, { line: 4 })));

    // Act
    memento.clearEditorState(input, group);
    expect(memento.loadEditorState(other, input)).toEqual({ line: 2 });
    memento.saveEditorState(other, input, { line: 3 });
    input.dispose();

    // Assert
    expect(memento.loadEditorState(other, resource)).toBeUndefined();
    expect(memento.loadEditorState(group, resource)).toEqual({ line: 4 });
});
