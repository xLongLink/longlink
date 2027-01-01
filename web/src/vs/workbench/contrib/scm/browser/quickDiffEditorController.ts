/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getOuterEditor } from '@/ui/editor/widget/codeEditor/embeddedCodeEditorWidget.js';
import { EmbeddedDiffEditorWidget } from '@/ui/editor/widget/diffEditor/embeddedDiffEditorWidget.js';
import { QuickDiffWidget } from '@/ui/features/scm/quickDiffWidget.js';
import * as domStylesheetsJs from '@/vs/base/browser/domStylesheets.js';
import { onUnexpectedError } from '@/vs/base/common/errors.js';
import { Event } from '@/vs/base/common/event.js';
import { KeyChord, KeyCode, KeyMod } from '@/vs/base/common/keyCodes.js';
import { Disposable, DisposableStore, IDisposable, toDisposable } from '@/vs/base/common/lifecycle.js';
import { rot } from '@/vs/base/common/numbers.js';
import { ISplice } from '@/vs/base/common/sequence.js';
import { ICodeEditor, IEditorMouseEvent, MouseTargetType } from '@/vs/editor/browser/editorBrowser.js';
import { EditorAction, registerEditorAction } from '@/vs/editor/browser/editorExtensions.js';
import { ICodeEditorService } from '@/vs/editor/browser/services/codeEditorService.js';
import { Position } from '@/vs/editor/common/core/position.js';
import { IChange } from '@/vs/editor/common/diff/legacyLinesDiffComputer.js';
import { IEditorContribution } from '@/vs/editor/common/editorCommon.js';
import { EditorContextKeys } from '@/vs/editor/common/editorContextKeys.js';
import * as nls from '@/vs/nls.js';
import { IAccessibilityService } from '@/vs/platform/accessibility/common/accessibility.js';
import {
    AccessibilitySignal,
    IAccessibilitySignalService
} from '@/vs/platform/accessibilitySignal/browser/accessibilitySignalService.js';
import { MenuId, MenuRegistry } from '@/vs/platform/actions/common/actions.js';
import { IConfigurationService } from '@/vs/platform/configuration/common/configuration.js';
import {
    ContextKeyExpr,
    IContextKey,
    IContextKeyService,
    RawContextKey
} from '@/vs/platform/contextkey/common/contextkey.js';
import { IInstantiationService, ServicesAccessor } from '@/vs/platform/instantiation/common/instantiation.js';
import { KeybindingsRegistry, KeybindingWeight } from '@/vs/platform/keybinding/common/keybindingsRegistry.js';
import { TextCompareEditorActiveContext } from '@/vs/workbench/common/contextkeys.js';
import { quickDiffDecorationCount } from '@/vs/workbench/contrib/scm/browser/quickDiffDecorator.js';
import { IQuickDiffModelService, QuickDiffModel } from '@/vs/workbench/contrib/scm/browser/quickDiffModel.js';
import {
    ChangeType,
    getChangeType,
    lineIntersectsChange,
    QuickDiffChange
} from '@/vs/workbench/contrib/scm/common/quickDiff.js';

export const isQuickDiffVisible = new RawContextKey<boolean>('dirtyDiffVisible', false);

export class QuickDiffEditorController extends Disposable implements IEditorContribution {
    public static readonly ID = 'editor.contrib.quickdiff';

    static get(editor: ICodeEditor): QuickDiffEditorController | null {
        return editor.getContribution<QuickDiffEditorController>(QuickDiffEditorController.ID);
    }

    private model: QuickDiffModel | null = null;
    private widget: QuickDiffWidget | null = null;
    private readonly isQuickDiffVisible!: IContextKey<boolean>;
    private session: IDisposable = Disposable.None;
    private mouseDownInfo: { lineNumber: number } | null = null;
    private enabled = false;
    private readonly gutterActionDisposables = new DisposableStore();
    private stylesheet: HTMLStyleElement;

    constructor(
        private editor: ICodeEditor,
        @IContextKeyService contextKeyService: IContextKeyService,
        @IConfigurationService
        private readonly configurationService: IConfigurationService,
        @IQuickDiffModelService
        private readonly quickDiffModelService: IQuickDiffModelService,
        @IInstantiationService
        private readonly instantiationService: IInstantiationService
    ) {
        super();
        this.enabled = !contextKeyService.getContextKeyValue('isInDiffEditor');
        this.stylesheet = domStylesheetsJs.createStyleSheet(undefined, undefined, this._store);

        if (this.enabled) {
            this.isQuickDiffVisible = isQuickDiffVisible.bindTo(contextKeyService);
            this._register(editor.onDidChangeModel(() => this.close()));

            const onDidChangeGutterAction = Event.filter(configurationService.onDidChangeConfiguration, (e) =>
                e.affectsConfiguration('scm.diffDecorationsGutterAction')
            );
            this._register(onDidChangeGutterAction(this.onDidChangeGutterAction.bind(this)));
            this.onDidChangeGutterAction();
        }
    }

    private onDidChangeGutterAction(): void {
        const gutterAction = this.configurationService.getValue<'diff' | 'none'>('scm.diffDecorationsGutterAction');

        this.gutterActionDisposables.clear();

        if (gutterAction === 'diff') {
            this.gutterActionDisposables.add(this.editor.onMouseDown((e) => this.onEditorMouseDown(e)));
            this.gutterActionDisposables.add(this.editor.onMouseUp((e) => this.onEditorMouseUp(e)));
            this.stylesheet.textContent = `
				.monaco-editor .dirty-diff-glyph {
					cursor: pointer;
				}

				.monaco-editor .margin-view-overlays .dirty-diff-glyph:hover::before {
					height: 100%;
					width: 6px;
					left: -6px;
				}

				.monaco-editor .margin-view-overlays .dirty-diff-deleted:hover::after {
					bottom: 0;
					border-top-width: 0;
					border-bottom-width: 0;
				}

				.monaco-editor .margin-view-overlays .dirty-diff-deleted.top:hover::after {
					top: 0;
					bottom: auto;
				}
			`;
        } else {
            this.stylesheet.textContent = ``;
        }
    }

    canNavigate(): boolean {
        return !this.widget || this.widget?.index === -1 || (!!this.model && this.model.changes.length > 1);
    }

    refresh(): void {
        this.widget?.showChange(this.widget.index, false);
    }

    toggleFocus(): void {
        if (this.widget) {
            this.widget.toggleFocus();
        }
    }

    next(lineNumber?: number): void {
        if (!this.assertWidget()) {
            return;
        }
        if (!this.widget || !this.model) {
            return;
        }

        let index: number;
        if (this.editor.hasModel() && (typeof lineNumber === 'number' || !this.widget.providerId)) {
            index = this.model.findNextClosestChange(
                typeof lineNumber === 'number' ? lineNumber : this.editor.getPosition().lineNumber,
                true,
                this.widget.providerId
            );
        } else {
            const providerChanges: number[] =
                this.model.quickDiffChanges.get(this.widget.providerId) ??
                this.model.quickDiffChanges.values().next().value!;
            const mapIndex = providerChanges.findIndex((value) => value === this.widget!.index);
            index = providerChanges[rot(mapIndex + 1, providerChanges.length)];
        }

        this.widget.showChange(index);
    }

    previous(lineNumber?: number): void {
        if (!this.assertWidget()) {
            return;
        }
        if (!this.widget || !this.model) {
            return;
        }

        let index: number;
        if (this.editor.hasModel() && (typeof lineNumber === 'number' || !this.widget.providerId)) {
            index = this.model.findPreviousClosestChange(
                typeof lineNumber === 'number' ? lineNumber : this.editor.getPosition().lineNumber,
                true,
                this.widget.providerId
            );
        } else {
            const providerChanges: number[] =
                this.model.quickDiffChanges.get(this.widget.providerId) ??
                this.model.quickDiffChanges.values().next().value!;
            const mapIndex = providerChanges.findIndex((value) => value === this.widget!.index);
            index = providerChanges[rot(mapIndex - 1, providerChanges.length)];
        }

        this.widget.showChange(index);
    }

    close(): void {
        this.session.dispose();
        this.session = Disposable.None;
    }

    private assertWidget(): boolean {
        if (!this.enabled) {
            return false;
        }

        if (this.widget) {
            if (!this.model || this.model.changes.length === 0) {
                this.close();
                return false;
            }

            return true;
        }

        const editorModel = this.editor.getModel();

        if (!editorModel) {
            return false;
        }

        const modelRef = this.quickDiffModelService.createQuickDiffModelReference(editorModel.uri);

        if (!modelRef) {
            return false;
        }

        if (modelRef.object.changes.length === 0) {
            modelRef.dispose();
            return false;
        }

        this.model = modelRef.object;
        this.widget = this.instantiationService.createInstance(QuickDiffWidget, this.editor, this.model, {
            previous: new ShowPreviousChangeAction(this.editor),
            next: new ShowNextChangeAction(this.editor)
        });
        this.isQuickDiffVisible.set(true);

        const disposables = new DisposableStore();
        disposables.add(Event.once(this.widget.onDidClose)(this.close.bind(this)));
        const onDidModelChange = Event.chain(this.model.onDidChange, ($) =>
            $.filter((e) => e.diff.length > 0).map((e) => e.diff)
        );

        onDidModelChange(this.onDidModelChange.bind(this), undefined, disposables);

        disposables.add(modelRef);
        disposables.add(this.widget);
        disposables.add(
            toDisposable(() => {
                this.model = null;
                this.widget = null;
                this.isQuickDiffVisible.set(false);
                this.editor.focus();
            })
        );

        this.session = disposables;
        return true;
    }

    private onDidModelChange(splices: ISplice<QuickDiffChange>[]): void {
        if (!this.model || !this.widget || this.widget.hasFocus()) {
            return;
        }

        for (const splice of splices) {
            if (splice.start <= this.widget.index) {
                this.next();
                return;
            }
        }

        this.refresh();
    }

    private onEditorMouseDown(e: IEditorMouseEvent): void {
        this.mouseDownInfo = null;

        const range = e.target.range;

        if (!range) {
            return;
        }

        if (!e.event.leftButton) {
            return;
        }

        if (e.target.type !== MouseTargetType.GUTTER_LINE_DECORATIONS) {
            return;
        }
        if (!e.target.element) {
            return;
        }
        if (e.target.element.className.indexOf('dirty-diff-glyph') < 0) {
            return;
        }

        const data = e.target.detail;
        const offsetLeftInGutter = e.target.element.offsetLeft;
        const gutterOffsetX = data.offsetX - offsetLeftInGutter;

        // TODO@joao TODO@alex TODO@martin this is such that we don't collide with folding
        if (gutterOffsetX < -3 || gutterOffsetX > 3) {
            // dirty diff decoration on hover is 6px wide
            return;
        }

        this.mouseDownInfo = { lineNumber: range.startLineNumber };
    }

    private onEditorMouseUp(e: IEditorMouseEvent): void {
        if (!this.mouseDownInfo) {
            return;
        }

        const { lineNumber } = this.mouseDownInfo;
        this.mouseDownInfo = null;

        const range = e.target.range;

        if (!range || range.startLineNumber !== lineNumber) {
            return;
        }

        if (e.target.type !== MouseTargetType.GUTTER_LINE_DECORATIONS) {
            return;
        }

        const editorModel = this.editor.getModel();

        if (!editorModel) {
            return;
        }

        const modelRef = this.quickDiffModelService.createQuickDiffModelReference(editorModel.uri);

        if (!modelRef) {
            return;
        }

        try {
            const index = modelRef.object.changes.findIndex((change) =>
                lineIntersectsChange(lineNumber, change.change)
            );

            if (index < 0) {
                return;
            }

            if (index === this.widget?.index) {
                this.close();
            } else {
                this.next(lineNumber);
            }
        } finally {
            modelRef.dispose();
        }
    }

    override dispose(): void {
        this.gutterActionDisposables.dispose();
        super.dispose();
    }
}

export class ShowPreviousChangeAction extends EditorAction {
    constructor(private readonly outerEditor?: ICodeEditor) {
        super({
            id: 'editor.action.dirtydiff.previous',
            label: nls.localize2('show previous change', 'Show Previous Change'),
            precondition: TextCompareEditorActiveContext.toNegated(),
            kbOpts: {
                kbExpr: EditorContextKeys.editorTextFocus,
                primary: KeyMod.Shift | KeyMod.Alt | KeyCode.F3,
                weight: KeybindingWeight.EditorContrib
            }
        });
    }

    run(accessor: ServicesAccessor): void {
        const outerEditor = this.outerEditor ?? getOuterEditorFromDiffEditor(accessor);

        if (!outerEditor) {
            return;
        }

        const controller = QuickDiffEditorController.get(outerEditor);

        if (!controller) {
            return;
        }

        if (!controller.canNavigate()) {
            return;
        }

        controller.previous();
    }
}
registerEditorAction(ShowPreviousChangeAction);

export class ShowNextChangeAction extends EditorAction {
    constructor(private readonly outerEditor?: ICodeEditor) {
        super({
            id: 'editor.action.dirtydiff.next',
            label: nls.localize2('show next change', 'Show Next Change'),
            precondition: TextCompareEditorActiveContext.toNegated(),
            kbOpts: {
                kbExpr: EditorContextKeys.editorTextFocus,
                primary: KeyMod.Alt | KeyCode.F3,
                weight: KeybindingWeight.EditorContrib
            }
        });
    }

    run(accessor: ServicesAccessor): void {
        const outerEditor = this.outerEditor ?? getOuterEditorFromDiffEditor(accessor);

        if (!outerEditor) {
            return;
        }

        const controller = QuickDiffEditorController.get(outerEditor);

        if (!controller) {
            return;
        }

        if (!controller.canNavigate()) {
            return;
        }

        controller.next();
    }
}
registerEditorAction(ShowNextChangeAction);

export class GotoPreviousChangeAction extends EditorAction {
    constructor() {
        super({
            id: 'workbench.action.editor.previousChange',
            label: nls.localize2('move to previous change', 'Go to Previous Change'),
            precondition: ContextKeyExpr.and(
                TextCompareEditorActiveContext.toNegated(),
                quickDiffDecorationCount.notEqualsTo(0)
            ),
            kbOpts: {
                kbExpr: EditorContextKeys.editorTextFocus,
                primary: KeyMod.Shift | KeyMod.Alt | KeyCode.F5,
                weight: KeybindingWeight.EditorContrib
            }
        });
    }

    async run(accessor: ServicesAccessor): Promise<void> {
        const outerEditor = getOuterEditorFromDiffEditor(accessor);
        const accessibilitySignalService = accessor.get(IAccessibilitySignalService);
        const accessibilityService = accessor.get(IAccessibilityService);
        const codeEditorService = accessor.get(ICodeEditorService);
        const quickDiffModelService = accessor.get(IQuickDiffModelService);

        if (!outerEditor || !outerEditor.hasModel()) {
            return;
        }

        const modelRef = quickDiffModelService.createQuickDiffModelReference(outerEditor.getModel().uri);
        try {
            if (!modelRef || modelRef.object.changes.length === 0) {
                return;
            }

            const lineNumber = outerEditor.getPosition().lineNumber;
            const index = modelRef.object.findPreviousClosestChange(lineNumber, false);
            const change = modelRef.object.changes[index];
            await playAccessibilitySymbolForChange(change.change, accessibilitySignalService);
            setPositionAndSelection(change.change, outerEditor, accessibilityService, codeEditorService);
        } finally {
            modelRef?.dispose();
        }
    }
}
registerEditorAction(GotoPreviousChangeAction);

export class GotoNextChangeAction extends EditorAction {
    constructor() {
        super({
            id: 'workbench.action.editor.nextChange',
            label: nls.localize2('move to next change', 'Go to Next Change'),
            precondition: ContextKeyExpr.and(
                TextCompareEditorActiveContext.toNegated(),
                quickDiffDecorationCount.notEqualsTo(0)
            ),
            kbOpts: {
                kbExpr: EditorContextKeys.editorTextFocus,
                primary: KeyMod.Alt | KeyCode.F5,
                weight: KeybindingWeight.EditorContrib
            }
        });
    }

    async run(accessor: ServicesAccessor): Promise<void> {
        const accessibilitySignalService = accessor.get(IAccessibilitySignalService);
        const outerEditor = getOuterEditorFromDiffEditor(accessor);
        const accessibilityService = accessor.get(IAccessibilityService);
        const codeEditorService = accessor.get(ICodeEditorService);
        const quickDiffModelService = accessor.get(IQuickDiffModelService);

        if (!outerEditor || !outerEditor.hasModel()) {
            return;
        }

        const modelRef = quickDiffModelService.createQuickDiffModelReference(outerEditor.getModel().uri);
        try {
            if (!modelRef || modelRef.object.changes.length === 0) {
                return;
            }

            const lineNumber = outerEditor.getPosition().lineNumber;
            const index = modelRef.object.findNextClosestChange(lineNumber, false);
            const change = modelRef.object.changes[index].change;
            await playAccessibilitySymbolForChange(change, accessibilitySignalService);
            setPositionAndSelection(change, outerEditor, accessibilityService, codeEditorService);
        } finally {
            modelRef?.dispose();
        }
    }
}
registerEditorAction(GotoNextChangeAction);

MenuRegistry.appendMenuItem(MenuId.MenubarGoMenu, {
    group: '7_change_nav',
    command: {
        id: 'editor.action.dirtydiff.next',
        title: nls.localize({ key: 'miGotoNextChange', comment: ['&& denotes a mnemonic'] }, 'Next &&Change')
    },
    order: 1
});

MenuRegistry.appendMenuItem(MenuId.MenubarGoMenu, {
    group: '7_change_nav',
    command: {
        id: 'editor.action.dirtydiff.previous',
        title: nls.localize({ key: 'miGotoPreviousChange', comment: ['&& denotes a mnemonic'] }, 'Previous &&Change')
    },
    order: 2
});

KeybindingsRegistry.registerCommandAndKeybindingRule({
    id: 'closeQuickDiff',
    weight: KeybindingWeight.EditorContrib + 50,
    primary: KeyCode.Escape,
    secondary: [KeyMod.Shift | KeyCode.Escape],
    when: ContextKeyExpr.and(isQuickDiffVisible),
    handler: (accessor: ServicesAccessor) => {
        const outerEditor = getOuterEditorFromDiffEditor(accessor);

        if (!outerEditor) {
            return;
        }

        const controller = QuickDiffEditorController.get(outerEditor);

        if (!controller) {
            return;
        }

        controller.close();
    }
});

KeybindingsRegistry.registerCommandAndKeybindingRule({
    id: 'toggleQuickDiffWidgetFocus',
    weight: KeybindingWeight.EditorContrib,
    primary: KeyChord(KeyMod.CtrlCmd | KeyCode.KeyK, KeyCode.F2),
    when: isQuickDiffVisible,
    handler: (accessor: ServicesAccessor) => {
        const outerEditor = getOuterEditorFromDiffEditor(accessor);
        if (!outerEditor) {
            return;
        }

        const controller = QuickDiffEditorController.get(outerEditor);
        if (!controller) {
            return;
        }

        controller.toggleFocus();
    }
});

function setPositionAndSelection(
    change: IChange,
    editor: ICodeEditor,
    accessibilityService: IAccessibilityService,
    codeEditorService: ICodeEditorService
) {
    const position = new Position(change.modifiedStartLineNumber, 1);
    editor.setPosition(position);
    editor.revealPositionInCenter(position);
    if (accessibilityService.isScreenReaderOptimized()) {
        editor.setSelection({
            startLineNumber: change.modifiedStartLineNumber,
            startColumn: 0,
            endLineNumber: change.modifiedStartLineNumber,
            endColumn: Number.MAX_VALUE
        });
        codeEditorService.getActiveCodeEditor()?.writeScreenReaderContent('diff-navigation');
    }
}

function playAccessibilitySymbolForChange(change: IChange, accessibilitySignalService: IAccessibilitySignalService) {
    const changeType = getChangeType(change);
    switch (changeType) {
        case ChangeType.Add:
            accessibilitySignalService
                .playSignal(AccessibilitySignal.diffLineInserted, {
                    allowManyInParallel: true,
                    source: 'quickDiffDecoration'
                })
                ?.catch(onUnexpectedError);
            break;
        case ChangeType.Delete:
            accessibilitySignalService
                .playSignal(AccessibilitySignal.diffLineDeleted, {
                    allowManyInParallel: true,
                    source: 'quickDiffDecoration'
                })
                ?.catch(onUnexpectedError);
            break;
        case ChangeType.Modify:
            accessibilitySignalService
                .playSignal(AccessibilitySignal.diffLineModified, {
                    allowManyInParallel: true,
                    source: 'quickDiffDecoration'
                })
                ?.catch(onUnexpectedError);
            break;
    }
    return Promise.resolve();
}

function getOuterEditorFromDiffEditor(accessor: ServicesAccessor): ICodeEditor | null {
    const diffEditors = accessor.get(ICodeEditorService).listDiffEditors();

    for (const diffEditor of diffEditors) {
        if (diffEditor.hasTextFocus() && diffEditor instanceof EmbeddedDiffEditorWidget) {
            return diffEditor.getParentEditor();
        }
    }

    return getOuterEditor(accessor);
}
