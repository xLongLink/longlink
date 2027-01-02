/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { $ } from '@/base/browser/dom.js';
import { mainWindow } from '@/base/browser/window.js';
import { asPromise } from '@/base/common/async.js';
import { toDisposable } from '@/base/common/lifecycle.js';
import { isMacintosh } from '@/base/common/platform.js';
import { mock } from '@web/tests/editor/core/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@web/tests/editor/core/common/utils.js';
import { ITreeViewsDnDService } from '@/editor/common/services/treeViewsDndService.js';
import { IConfigurationService } from '@/platform/configuration/common/configuration.js';
import { IDialogService } from '@/platform/dialogs/common/dialogs.js';
import { LocalSelectionTransfer } from '@/platform/dnd/browser/dnd.js';
import { TestConfigurationService } from '@web/tests/editor/platform/configuration/common/testConfigurationService.js';
import { TestInstantiationService } from '@web/tests/editor/platform/instantiation/common/instantiationServiceMock.js';
import { TestThemeService } from '@web/tests/editor/platform/theme/common/testThemeService.js';
import { IThemeService } from '@/platform/theme/common/themeService.js';
import { IWorkspaceContextService } from '@/platform/workspace/common/workspace.js';

import { DraggedEditorGroupIdentifier, DraggedEditorIdentifier } from '@/workbench/browser/dnd.js';
import {
    DEFAULT_EDITOR_PART_OPTIONS,
    GroupTransferKind,
    IEditorGroupsView,
    IEditorGroupView
} from '@/workbench/browser/parts/editor/editor.js';
import { EditorDropTarget } from '@/ui/workbench/parts/editor/editorDropTarget.js';
import { EditorInputCapabilities, EditorInputWithOptions, GroupIdentifier } from '@/workbench/common/editor.js';
import { EditorInput } from '@/workbench/common/editor/editorInput.js';
import {
    GroupDirection,
    IEditorGroup,
    IEditorGroupsService,
    IEditorPart,
    IMergeGroupOptions,
    MergeGroupMode
} from '@/workbench/services/editor/common/editorGroupsService.js';
import { IEditorService } from '@/workbench/services/editor/common/editorService.js';

suite('EditorDropTarget', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();
    const editorTransfer = LocalSelectionTransfer.getInstance<DraggedEditorIdentifier>();
    const groupTransfer = LocalSelectionTransfer.getInstance<DraggedEditorGroupIdentifier>();

    interface ITestSetup {
        readonly groupElement: HTMLElement;
        readonly operations: string[];
        /** How the drop transfers editors, as it asks the part of the target group where they land. */
        readonly transferKinds: GroupTransferKind[];
    }

    function setup(options?: {
        readonly fromOtherPart?: boolean;
        readonly moveVeto?: string;
        readonly closeEmptyGroups?: boolean;
        readonly sourceCount?: number;
        readonly dragGroup?: boolean;
        readonly addsGroupsToSourcePart?: boolean;
        readonly dropIntoEditor?: boolean;
        readonly allowDropIntoGroup?: boolean;
    }): ITestSetup {
        const operations: string[] = [];
        const transferKinds: GroupTransferKind[] = [];

        const groupElement = $('div');
        groupElement.style.cssText = 'position: fixed; left: 0; top: 0; width: 300px; height: 300px;';
        mainWindow.document.body.appendChild(groupElement);
        store.add(toDisposable(() => groupElement.remove()));
        const editor = new (class extends mock<EditorInput>() {
            override readonly typeId = 'testEditorInput';
            override readonly resource = undefined;
            override hasCapability(): boolean {
                return false;
            }
            override isDirty(): boolean {
                return false;
            }
            override canMove(): true | string {
                return options?.moveVeto ?? true;
            }
            override getName(): string {
                return 'editor';
            }
        })();
        // A group of the part of the source group, where a compact auxiliary window adds its groups instead
        const addGroupsHere = new (class extends mock<IEditorGroupView>() {
            override readonly id = 3;
        })();
        const groupsView = new (class extends mock<IEditorGroupsView>() {
            override readonly partOptions = {
                ...DEFAULT_EDITOR_PART_OPTIONS,
                allowDropIntoGroup: options?.allowDropIntoGroup ?? true,
                splitOnDragAndDrop: true,
                openSideBySideDirection: 'right' as const,
                closeEmptyGroups: options?.closeEmptyGroups ?? false
            };
            override getTransferTarget(
                kind: GroupTransferKind,
                _source: IEditorGroupView | GroupIdentifier,
                location: IEditorGroupView
            ): IEditorGroupView {
                transferKinds.push(kind);
                return options?.addsGroupsToSourcePart && kind !== GroupTransferKind.Merge ? addGroupsHere : location;
            }
        })();
        const groupView = new (class extends mock<IEditorGroupView>() {
            override readonly element = groupElement;
            override readonly isEmpty = true;
            override readonly groupsView = groupsView;
            override readonly activeEditor = options?.dropIntoEditor
                ? new (class extends mock<EditorInput>() {
                      override readonly typeId = 'droppableEditorInput';
                      override readonly resource = undefined;
                      override hasCapability(capability: EditorInputCapabilities): boolean {
                          return capability === EditorInputCapabilities.CanDropIntoEditor;
                      }
                  })()
                : null;
            override isActive(): boolean {
                return true;
            }
            override isSticky(): boolean {
                return false;
            }
            override focus(): void {}
        })();
        const sourceGroup = new (class extends mock<IEditorGroup>() {
            override readonly id = 1;
            override readonly count = options?.sourceCount ?? 2;
            override readonly editors = [editor];
            override moveEditors(editors: EditorInputWithOptions[], target: IEditorGroup): boolean {
                operations.push(
                    `move ${editors.length} editor(s) to ${target === groupView ? 'target group' : 'new group'}`
                );
                return true;
            }
        })();
        const newGroup = new (class extends mock<IEditorGroup>() {
            override focus(): void {}
        })();

        const part = new (class extends mock<IEditorPart>() {
            override readonly windowId = mainWindow.vscodeWindowId;
            override readonly groups = [];
        })();
        const otherPart = new (class extends mock<IEditorPart>() {
            override readonly windowId = mainWindow.vscodeWindowId;
            override readonly groups = [];
        })();

        const instantiation = store.add(new TestInstantiationService());
        instantiation.stub(IThemeService, new TestThemeService());
        instantiation.stub(
            IConfigurationService,
            new TestConfigurationService({ 'editor.dropIntoEditor.enabled': !!options?.dropIntoEditor })
        );
        instantiation.stub(
            IEditorGroupsService,
            new (class extends mock<IEditorGroupsService>() {
                override readonly groups = [groupView];
                override getGroup(): IEditorGroup {
                    return sourceGroup;
                }
                override getPart(group: IEditorGroup): IEditorPart {
                    return options?.fromOtherPart && (group === sourceGroup || group === addGroupsHere)
                        ? otherPart
                        : part;
                }
                override moveGroup(
                    group: IEditorGroup,
                    location: IEditorGroup,
                    direction: GroupDirection
                ): IEditorGroup {
                    operations.push(`move group ${direction}`);
                    return newGroup;
                }
                override copyGroup(
                    group: IEditorGroup,
                    location: IEditorGroup,
                    direction: GroupDirection
                ): IEditorGroup {
                    operations.push(`copy group ${direction}`);
                    return newGroup;
                }
                override mergeGroup(group: IEditorGroup, target: IEditorGroup, options?: IMergeGroupOptions): boolean {
                    operations.push(`merge group${options?.mode === MergeGroupMode.COPY_EDITORS ? ' as copy' : ''}`);
                    return true;
                }
                override activateGroup(group: IEditorGroup): IEditorGroup {
                    operations.push('activate');
                    return group;
                }
                override addGroup(location: IEditorGroup, direction: GroupDirection): IEditorGroup {
                    operations.push(`split ${direction}`);
                    return newGroup;
                }
            })()
        );
        instantiation.stub(IEditorService, {});
        instantiation.stub(ITreeViewsDnDService, {});
        instantiation.stub(IWorkspaceContextService, {});
        instantiation.stub(
            IDialogService,
            new (class extends mock<IDialogService>() {
                override error(message: string): Promise<void> {
                    return asPromise(() => {
                        operations.push(`veto: ${message}`);
                    });
                }
            })()
        );
        store.add(instantiation.createInstance(EditorDropTarget, groupsView, groupElement, {}));

        if (options?.dragGroup) {
            groupTransfer.setData([new DraggedEditorGroupIdentifier(1)], DraggedEditorGroupIdentifier.prototype);
            store.add(toDisposable(() => groupTransfer.clearData(DraggedEditorGroupIdentifier.prototype)));
        } else {
            editorTransfer.setData(
                [new DraggedEditorIdentifier({ editor, groupId: 1 })],
                DraggedEditorIdentifier.prototype
            );
            store.add(toDisposable(() => editorTransfer.clearData(DraggedEditorIdentifier.prototype)));
        }

        return { groupElement, operations, transferKinds };
    }

    function dispatch(
        target: Element,
        type: string,
        clientX: number,
        clientY: number,
        dataTransfer = new DataTransfer(),
        copy = false
    ): void {
        target.dispatchEvent(
            new DragEvent(type, {
                dataTransfer,
                clientX,
                clientY,
                bubbles: true,
                cancelable: true,
                altKey: copy && isMacintosh,
                ctrlKey: copy && !isMacintosh
            })
        );
    }

    function getOverlay(groupElement: HTMLElement): HTMLElement | null {
        return groupElement.querySelector<HTMLElement>('#monaco-workbench-editor-drop-overlay');
    }

    test('Shift lets a drag enter the editor and dismisses an existing drop overlay', () => {
        const { groupElement, operations } = setup({ dropIntoEditor: true });
        const shift = { bubbles: true, shiftKey: true, dataTransfer: new DataTransfer() };

        groupElement.dispatchEvent(new DragEvent('dragenter', shift));
        assert.strictEqual(getOverlay(groupElement), null);
        dispatch(groupElement, 'dragenter', 150, 150);
        const overlay = getOverlay(groupElement)!;
        dispatch(overlay, 'dragover', 150, 150);
        const prompt = overlay.querySelector<HTMLElement>('.editor-group-overlay-drop-into-prompt')!;
        assert.strictEqual(prompt.style.opacity, '1');
        overlay.dispatchEvent(new DragEvent('dragover', shift));

        assert.strictEqual(getOverlay(groupElement), null);
        assert.deepStrictEqual(operations, []);
    });

    test('a group that disallows drops rejects an editor drag', () => {
        const { groupElement } = setup({ allowDropIntoGroup: false });
        const transfer = new DataTransfer();
        transfer.dropEffect = 'move';

        dispatch(groupElement, 'dragenter', 5, 150, transfer);

        assert.strictEqual(transfer.dropEffect, 'none');
        assert.strictEqual(getOverlay(groupElement), null);
    });

    test('a drop before the first dragover uses the drop position', () => {
        const { groupElement, operations } = setup();

        dispatch(groupElement, 'dragenter', 150, 150);
        dispatch(getOverlay(groupElement)!, 'drop', 150, 295);

        assert.deepStrictEqual(operations, [`split ${GroupDirection.DOWN}`, 'move 1 editor(s) to new group']);
    });

    test('shows the overlay and splits on an edge drop', () => {
        const { groupElement, operations } = setup();

        dispatch(groupElement, 'dragenter', 5, 150);
        const overlay = getOverlay(groupElement);
        dispatch(overlay!, 'dragover', 5, 150);
        const overlayOnEdgeOver = !!getOverlay(groupElement);
        dispatch(overlay!, 'drop', 5, 150);
        dispatch(groupElement, 'dragend', 5, 150);

        assert.deepStrictEqual(
            { overlayOnEnter: !!overlay, overlayOnEdgeOver, overlayAfterDrop: !!getOverlay(groupElement), operations },
            {
                overlayOnEnter: true,
                overlayOnEdgeOver: true,
                overlayAfterDrop: false,
                operations: [`split ${GroupDirection.LEFT}`, 'move 1 editor(s) to new group']
            }
        );
    });

    test('an editor dropped on an edge of a group of another part, which it cannot go to, adds no group and moves nothing', () => {
        const { groupElement, operations } = setup({ fromOtherPart: true, moveVeto: 'Cannot leave' });

        dispatch(groupElement, 'dragenter', 5, 150);
        const overlay = getOverlay(groupElement);
        dispatch(overlay!, 'dragover', 5, 150);
        dispatch(overlay!, 'drop', 5, 150);
        dispatch(groupElement, 'dragend', 5, 150);

        assert.deepStrictEqual(operations, ['veto: Cannot leave']);
    });

    test('the only editor of a group dropped on an edge of another part, which it cannot go to, does not move its group', () => {
        const { groupElement, operations } = setup({
            fromOtherPart: true,
            moveVeto: 'Cannot leave',
            closeEmptyGroups: true,
            sourceCount: 1
        });

        dispatch(groupElement, 'dragenter', 5, 150);
        const overlay = getOverlay(groupElement);
        dispatch(overlay!, 'dragover', 5, 150);
        dispatch(overlay!, 'drop', 5, 150);
        dispatch(groupElement, 'dragend', 5, 150);

        assert.deepStrictEqual(operations, ['veto: Cannot leave']);
    });

    test('the only editor of a group dropped on an edge of another part, which it can go to, still moves its group', () => {
        const { groupElement, operations } = setup({ fromOtherPart: true, closeEmptyGroups: true, sourceCount: 1 });

        dispatch(groupElement, 'dragenter', 5, 150);
        const overlay = getOverlay(groupElement);
        dispatch(overlay!, 'dragover', 5, 150);
        dispatch(overlay!, 'drop', 5, 150);
        dispatch(groupElement, 'dragend', 5, 150);

        assert.deepStrictEqual(operations, [`move group ${GroupDirection.LEFT}`]);
    });

    test('a group copied by a drop on an edge of another part, whose editor cannot go there, adds no group: the copy shares its editors', () => {
        const { groupElement, operations } = setup({ fromOtherPart: true, moveVeto: 'Cannot leave', dragGroup: true });

        dispatch(groupElement, 'dragenter', 5, 150, undefined, true);
        const overlay = getOverlay(groupElement);
        dispatch(overlay!, 'dragover', 5, 150, undefined, true);
        dispatch(overlay!, 'drop', 5, 150, undefined, true);
        dispatch(groupElement, 'dragend', 5, 150, undefined, true);

        assert.deepStrictEqual(operations, ['veto: Cannot leave']);
    });

    test('a group copied by a drop on an edge of a compact auxiliary window, which adds its groups to the window of the group, is copied without asking its editors', () => {
        const { groupElement, operations } = setup({
            fromOtherPart: true,
            moveVeto: 'Cannot leave',
            dragGroup: true,
            addsGroupsToSourcePart: true
        });

        dispatch(groupElement, 'dragenter', 5, 150, undefined, true);
        const overlay = getOverlay(groupElement);
        dispatch(overlay!, 'dragover', 5, 150, undefined, true);
        dispatch(overlay!, 'drop', 5, 150, undefined, true);
        dispatch(groupElement, 'dragend', 5, 150, undefined, true);

        assert.deepStrictEqual(operations, [`copy group ${GroupDirection.LEFT}`, 'activate']);
    });

    test('a drop asks the part of the group where the editors land as the operation it runs puts them', () => {
        const drop = (options: Parameters<typeof setup>[0], x: number, y: number, copy: boolean) => {
            const { groupElement, transferKinds } = setup({ fromOtherPart: true, ...options });
            dispatch(groupElement, 'dragenter', x, y, undefined, copy);
            const overlay = getOverlay(groupElement);
            dispatch(overlay!, 'dragover', x, y, undefined, copy);
            dispatch(overlay!, 'drop', x, y, undefined, copy);
            dispatch(groupElement, 'dragend', x, y, undefined, copy);
            return transferKinds;
        };

        assert.deepStrictEqual(
            {
                groupCopiedOnEdge: drop({ dragGroup: true }, 5, 150, true),
                groupMovedOnEdge: drop({ dragGroup: true }, 5, 150, false),
                groupMergedIntoGroup: drop({ dragGroup: true }, 150, 100, false),
                editorOnEdge: drop({}, 5, 150, false),
                lastEditorOnEdge: drop({ closeEmptyGroups: true, sourceCount: 1 }, 5, 150, false),
                editorIntoGroup: drop({}, 150, 100, false)
            },
            {
                groupCopiedOnEdge: [GroupTransferKind.CopyGroup],
                groupMovedOnEdge: [GroupTransferKind.MoveGroup],
                groupMergedIntoGroup: [GroupTransferKind.Merge],
                editorOnEdge: [GroupTransferKind.AddGroup],
                lastEditorOnEdge: [GroupTransferKind.MoveGroup],
                editorIntoGroup: [GroupTransferKind.Merge]
            }
        );
    });

    test('a group copied by a drop into a group of another part copies each editor, so an editor that is not a singleton is not asked', () => {
        const { groupElement, operations } = setup({ fromOtherPart: true, moveVeto: 'Cannot leave', dragGroup: true });

        dispatch(groupElement, 'dragenter', 150, 100, undefined, true);
        const overlay = getOverlay(groupElement);
        dispatch(overlay!, 'dragover', 150, 100, undefined, true);
        dispatch(overlay!, 'drop', 150, 100, undefined, true);
        dispatch(groupElement, 'dragend', 150, 100, undefined, true);

        assert.deepStrictEqual(operations, ['merge group as copy']);
    });
});
