/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { alert } from '@vswork/ui/base/aria/aria.js';
import { MarkdownString } from '@vswork/core/common/htmlContent.js';
import { KeyChord, KeyCode, KeyMod } from '@vswork/core/common/keyCodes.js';
import { IDisposable } from '@vswork/core/common/lifecycle.js';
import '@/vs/editor/contrib/anchorSelect/browser/anchorSelect.css';
import { localize, localize2 } from '@vswork/core/nls.js';
import { IContextKey, IContextKeyService, RawContextKey } from '@vswork/platform/contextkey/common/contextkey.js';
import { KeybindingWeight } from '@vswork/platform/keybinding/common/keybindingsRegistry.js';

import { ICodeEditor } from '@/vs/editor/browser/editorBrowser.js';
import {
    EditorAction,
    EditorContributionInstantiation,
    registerEditorAction,
    registerEditorContribution,
    ServicesAccessor
} from '@/vs/editor/browser/editorExtensions.js';
import { Selection } from '@/vs/editor/common/core/selection.js';
import { IEditorContribution, ScrollType } from '@/vs/editor/common/editorCommon.js';
import { EditorContextKeys } from '@/vs/editor/common/editorContextKeys.js';
import { TrackedRangeStickiness } from '@/vs/editor/common/model.js';

export const SelectionAnchorSet = new RawContextKey('selectionAnchorSet', false);

export class SelectionAnchorController implements IEditorContribution {
    public static readonly ID = 'editor.contrib.selectionAnchorController';

    static get(editor: ICodeEditor): SelectionAnchorController | null {
        return editor.getContribution<SelectionAnchorController>(SelectionAnchorController.ID);
    }

    private decorationId: string | undefined;
    private selectionAnchorSetContextKey: IContextKey<boolean>;
    private modelChangeListener: IDisposable;

    constructor(
        private editor: ICodeEditor,
        @IContextKeyService contextKeyService: IContextKeyService
    ) {
        this.selectionAnchorSetContextKey = SelectionAnchorSet.bindTo(contextKeyService);
        this.modelChangeListener = editor.onDidChangeModel(() => this.selectionAnchorSetContextKey.reset());
    }

    setSelectionAnchor(): void {
        if (this.editor.hasModel()) {
            const position = this.editor.getPosition();
            this.editor.changeDecorations((accessor) => {
                if (this.decorationId) {
                    accessor.removeDecoration(this.decorationId);
                }
                this.decorationId = accessor.addDecoration(Selection.fromPositions(position, position), {
                    description: 'selection-anchor',
                    stickiness: TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
                    hoverMessage: new MarkdownString().appendText(localize('selectionAnchor', 'Selection Anchor')),
                    className: 'selection-anchor'
                });
            });
            this.selectionAnchorSetContextKey.set(!!this.decorationId);
            alert(localize('anchorSet', 'Anchor set at {0}:{1}', position.lineNumber, position.column));
        }
    }

    goToSelectionAnchor(): void {
        if (this.editor.hasModel() && this.decorationId) {
            const anchorPosition = this.editor.getModel().getDecorationRange(this.decorationId);
            if (anchorPosition) {
                const position = anchorPosition.getStartPosition();
                this.editor.setPosition(position);
                this.editor.revealPositionInCenterIfOutsideViewport(position, ScrollType.Smooth);
            }
        }
    }

    selectFromAnchorToCursor(): void {
        if (this.editor.hasModel() && this.decorationId) {
            const start = this.editor.getModel().getDecorationRange(this.decorationId);
            if (start) {
                const end = this.editor.getPosition();
                this.editor.setSelection(Selection.fromPositions(start.getStartPosition(), end));
                this.cancelSelectionAnchor();
            }
        }
    }

    cancelSelectionAnchor(): void {
        if (this.decorationId) {
            const decorationId = this.decorationId;
            this.editor.changeDecorations((accessor) => {
                accessor.removeDecoration(decorationId);
                this.decorationId = undefined;
            });
            this.selectionAnchorSetContextKey.set(false);
        }
    }

    dispose(): void {
        this.cancelSelectionAnchor();
        this.modelChangeListener.dispose();
    }
}

class SetSelectionAnchor extends EditorAction {
    constructor() {
        super({
            id: 'editor.action.setSelectionAnchor',
            label: localize2('setSelectionAnchor', 'Set Selection Anchor'),
            precondition: undefined,
            kbOpts: {
                kbExpr: EditorContextKeys.editorTextFocus,
                primary: KeyChord(KeyMod.CtrlCmd | KeyCode.KeyK, KeyMod.CtrlCmd | KeyCode.KeyB),
                weight: KeybindingWeight.EditorContrib
            }
        });
    }

    run(_accessor: ServicesAccessor, editor: ICodeEditor): void {
        SelectionAnchorController.get(editor)?.setSelectionAnchor();
    }
}

class GoToSelectionAnchor extends EditorAction {
    constructor() {
        super({
            id: 'editor.action.goToSelectionAnchor',
            label: localize2('goToSelectionAnchor', 'Go to Selection Anchor'),
            precondition: SelectionAnchorSet
        });
    }

    run(_accessor: ServicesAccessor, editor: ICodeEditor): void {
        SelectionAnchorController.get(editor)?.goToSelectionAnchor();
    }
}

class SelectFromAnchorToCursor extends EditorAction {
    constructor() {
        super({
            id: 'editor.action.selectFromAnchorToCursor',
            label: localize2('selectFromAnchorToCursor', 'Select from Anchor to Cursor'),
            precondition: SelectionAnchorSet,
            kbOpts: {
                kbExpr: EditorContextKeys.editorTextFocus,
                primary: KeyChord(KeyMod.CtrlCmd | KeyCode.KeyK, KeyMod.CtrlCmd | KeyCode.KeyK),
                weight: KeybindingWeight.EditorContrib
            }
        });
    }

    run(_accessor: ServicesAccessor, editor: ICodeEditor): void {
        SelectionAnchorController.get(editor)?.selectFromAnchorToCursor();
    }
}

class CancelSelectionAnchor extends EditorAction {
    constructor() {
        super({
            id: 'editor.action.cancelSelectionAnchor',
            label: localize2('cancelSelectionAnchor', 'Cancel Selection Anchor'),
            precondition: SelectionAnchorSet,
            kbOpts: {
                kbExpr: EditorContextKeys.editorTextFocus,
                primary: KeyCode.Escape,
                weight: KeybindingWeight.EditorContrib
            }
        });
    }

    run(_accessor: ServicesAccessor, editor: ICodeEditor): void {
        SelectionAnchorController.get(editor)?.cancelSelectionAnchor();
    }
}

registerEditorContribution(
    SelectionAnchorController.ID,
    SelectionAnchorController,
    EditorContributionInstantiation.Lazy
);
registerEditorAction(SetSelectionAnchor);
registerEditorAction(GoToSelectionAnchor);
registerEditorAction(SelectFromAnchorToCursor);
registerEditorAction(CancelSelectionAnchor);
