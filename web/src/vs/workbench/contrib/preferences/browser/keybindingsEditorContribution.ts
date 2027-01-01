/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { RunOnceScheduler } from '@vswork/core/common/async.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { MarkdownString } from '@vswork/core/common/htmlContent.js';
import { Node, parseTree } from '@vswork/core/common/json.js';
import { KeybindingParser } from '@vswork/core/common/keybindingParser.js';
import { Disposable, MutableDisposable } from '@vswork/core/common/lifecycle.js';
import { isEqual } from '@vswork/core/common/resources.js';
import { ThemeColor } from '@vswork/core/common/themables.js';
import { assertReturnsDefined } from '@vswork/core/common/types.js';
import * as nls from '@vswork/core/nls.js';
import { ICodeEditor } from '@vswork/editor/browser/editorBrowser.js';
import {
    EditorContributionInstantiation,
    registerEditorContribution
} from '@vswork/editor/browser/editorExtensions.js';
import { overviewRulerError, overviewRulerInfo } from '@vswork/editor/common/core/editorColorRegistry.js';
import { Range } from '@vswork/editor/common/core/range.js';
import { IEditorDecorationsCollection } from '@vswork/editor/common/editorCommon.js';
import {
    IModelDeltaDecoration,
    ITextModel,
    OverviewRulerLane,
    TrackedRangeStickiness
} from '@vswork/editor/common/model.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';
import { themeColorFromId } from '@vswork/platform/theme/common/themeService.js';

import { WindowsNativeResolvedKeybinding } from '@/vs/workbench/services/keybinding/common/windowsKeyboardMapper.js';
import {
    DEFINE_KEYBINDING_EDITOR_CONTRIB_ID,
    IDefineKeybindingEditorContribution
} from '@/vs/workbench/services/preferences/common/preferences.js';
import { IUserDataProfileService } from '@/vs/workbench/services/userDataProfile/common/userDataProfile.js';
import { KeybindingInserter } from '@/vs/workbench/contrib/preferences/common/keybindingInserter.js';
import { DefineKeybindingOverlayWidget } from '@/vs/workbench/contrib/preferences/browser/keybindingWidgets.js';

const NLS_KB_LAYOUT_ERROR_MESSAGE = nls.localize(
    'defineKeybinding.kbLayoutErrorMessage',
    "You won't be able to produce this key combination under your current keyboard layout."
);

class DefineKeybindingEditorContribution extends Disposable implements IDefineKeybindingEditorContribution {
    private readonly _keybindingDecorationRenderer = this._register(
        new MutableDisposable<KeybindingEditorDecorationsRenderer>()
    );

    private readonly _defineWidget: DefineKeybindingOverlayWidget;

    constructor(
        private _editor: ICodeEditor,
        @IInstantiationService
        private readonly _instantiationService: IInstantiationService,
        @IUserDataProfileService
        private readonly _userDataProfileService: IUserDataProfileService
    ) {
        super();

        this._defineWidget = this._register(
            this._instantiationService.createInstance(DefineKeybindingOverlayWidget, this._editor)
        );
        this._register(this._editor.onDidChangeModel((_e) => this._update()));
        this._update();
    }

    private _update(): void {
        this._keybindingDecorationRenderer.value = isInterestingEditorModel(this._editor, this._userDataProfileService)
            ? // Decorations are shown for the default keybindings.json **and** for the user keybindings.json
              this._instantiationService.createInstance(KeybindingEditorDecorationsRenderer, this._editor)
            : undefined;
    }

    showDefineKeybindingWidget(): void {
        if (isInterestingEditorModel(this._editor, this._userDataProfileService)) {
            this._defineWidget
                .start()
                .then((keybinding) => this._onAccepted(keybinding))
                .catch(onUnexpectedError);
        }
    }

    private _onAccepted(keybinding: string | null): void {
        this._editor.focus();
        if (keybinding && this._editor.hasModel()) {
            let bindingText = [
                '{',
                '\t"key": ' + JSON.stringify(keybinding) + ',',
                '\t"command": "commandId",',
                '\t"when": "editorTextFocus"',
                '}'
            ].join('\n');

            const smartInsertInfo = KeybindingInserter.findInsertionPoint(
                this._editor.getModel(),
                this._editor.getPosition()
            );
            bindingText = smartInsertInfo.prepend + bindingText + smartInsertInfo.append;
            this._editor.setPosition(smartInsertInfo.position);

            this._editor.executeEdits('keybinding', [{ range: this._editor.getSelection()!, text: bindingText }]);
        }
    }
}

export class KeybindingEditorDecorationsRenderer extends Disposable {
    private _updateDecorations: RunOnceScheduler;
    private readonly _dec: IEditorDecorationsCollection;

    constructor(
        private _editor: ICodeEditor,
        @IKeybindingService private readonly _keybindingService: IKeybindingService
    ) {
        super();
        this._dec = this._editor.createDecorationsCollection();

        this._updateDecorations = this._register(new RunOnceScheduler(() => this._updateDecorationsNow(), 500));

        const model = assertReturnsDefined(this._editor.getModel());
        this._register(model.onDidChangeContent(() => this._updateDecorations.schedule()));
        this._register(this._keybindingService.onDidUpdateKeybindings(() => this._updateDecorations.schedule()));
        this._register({
            dispose: () => {
                this._dec.clear();
                this._updateDecorations.cancel();
            }
        });
        this._updateDecorations.schedule();
    }

    private _updateDecorationsNow(): void {
        const model = assertReturnsDefined(this._editor.getModel());

        const newDecorations: IModelDeltaDecoration[] = [];

        const root = parseTree(model.getValue());
        if (root && Array.isArray(root.children)) {
            for (let i = 0, len = root.children.length; i < len; i++) {
                const entry = root.children[i];
                const dec = this._getDecorationForEntry(model, entry);
                if (dec !== null) {
                    newDecorations.push(dec);
                }
            }
        }

        this._dec.set(newDecorations);
    }

    private _getDecorationForEntry(model: ITextModel, entry: Node): IModelDeltaDecoration | null {
        if (!Array.isArray(entry.children)) {
            return null;
        }
        for (let i = 0, len = entry.children.length; i < len; i++) {
            const prop = entry.children[i];
            if (prop.type !== 'property') {
                continue;
            }
            if (!Array.isArray(prop.children) || prop.children.length !== 2) {
                continue;
            }
            const key = prop.children[0];
            if (key.value !== 'key') {
                continue;
            }
            const value = prop.children[1];
            if (value.type !== 'string' || typeof value.value !== 'string') {
                continue;
            }

            const resolvedKeybindings = this._keybindingService.resolveUserBinding(value.value);
            if (resolvedKeybindings.length === 0) {
                return this._createDecoration(true, null, null, model, value);
            }
            const resolvedKeybinding = resolvedKeybindings[0];
            let usLabel: string | null = null;
            if (resolvedKeybinding instanceof WindowsNativeResolvedKeybinding) {
                usLabel = resolvedKeybinding.getUSLabel();
            }
            if (!resolvedKeybinding.isWYSIWYG()) {
                const uiLabel = resolvedKeybinding.getLabel();
                if (typeof uiLabel === 'string' && value.value.toLowerCase() === uiLabel.toLowerCase()) {
                    // coincidentally, this is actually WYSIWYG
                    return null;
                }
                return this._createDecoration(false, resolvedKeybinding.getLabel(), usLabel, model, value);
            }
            if (/abnt_|oem_/.test(value.value)) {
                return this._createDecoration(false, resolvedKeybinding.getLabel(), usLabel, model, value);
            }
            const expectedUserSettingsLabel = resolvedKeybinding.getUserSettingsLabel();
            if (
                typeof expectedUserSettingsLabel === 'string' &&
                !KeybindingEditorDecorationsRenderer._userSettingsFuzzyEquals(value.value, expectedUserSettingsLabel)
            ) {
                return this._createDecoration(false, resolvedKeybinding.getLabel(), usLabel, model, value);
            }
            return null;
        }
        return null;
    }

    static _userSettingsFuzzyEquals(a: string, b: string): boolean {
        a = a.trim().toLowerCase();
        b = b.trim().toLowerCase();

        if (a === b) {
            return true;
        }

        const aKeybinding = KeybindingParser.parseKeybinding(a);
        const bKeybinding = KeybindingParser.parseKeybinding(b);
        if (aKeybinding === null && bKeybinding === null) {
            return true;
        }
        if (!aKeybinding || !bKeybinding) {
            return false;
        }
        return aKeybinding.equals(bKeybinding);
    }

    private _createDecoration(
        isError: boolean,
        uiLabel: string | null,
        usLabel: string | null,
        model: ITextModel,
        keyNode: Node
    ): IModelDeltaDecoration {
        let msg: MarkdownString;
        let className: string;
        let overviewRulerColor: ThemeColor;

        if (isError) {
            // this is the error case
            msg = new MarkdownString().appendText(NLS_KB_LAYOUT_ERROR_MESSAGE);
            className = 'keybindingError';
            overviewRulerColor = themeColorFromId(overviewRulerError);
        } else {
            // this is the info case
            if (usLabel && uiLabel !== usLabel) {
                msg = new MarkdownString(
                    nls.localize(
                        {
                            key: 'defineKeybinding.kbLayoutLocalAndUSMessage',
                            comment: [
                                'Please translate maintaining the stars (*) around the placeholders such that they will be rendered in bold.',
                                'The placeholders will contain a keyboard combination e.g. Ctrl+Shift+/'
                            ]
                        },
                        '**{0}** for your current keyboard layout (**{1}** for US standard).',
                        uiLabel,
                        usLabel
                    )
                );
            } else {
                msg = new MarkdownString(
                    nls.localize(
                        {
                            key: 'defineKeybinding.kbLayoutLocalMessage',
                            comment: [
                                'Please translate maintaining the stars (*) around the placeholder such that it will be rendered in bold.',
                                'The placeholder will contain a keyboard combination e.g. Ctrl+Shift+/'
                            ]
                        },
                        '**{0}** for your current keyboard layout.',
                        uiLabel
                    )
                );
            }
            className = 'keybindingInfo';
            overviewRulerColor = themeColorFromId(overviewRulerInfo);
        }

        const startPosition = model.getPositionAt(keyNode.offset);
        const endPosition = model.getPositionAt(keyNode.offset + keyNode.length);
        const range = new Range(
            startPosition.lineNumber,
            startPosition.column,
            endPosition.lineNumber,
            endPosition.column
        );

        // icon + highlight + message decoration
        return {
            range: range,
            options: {
                description: 'keybindings-widget',
                stickiness: TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
                className: className,
                hoverMessage: msg,
                overviewRuler: { color: overviewRulerColor, position: OverviewRulerLane.Right }
            }
        };
    }
}

function isInterestingEditorModel(editor: ICodeEditor, userDataProfileService: IUserDataProfileService): boolean {
    const model = editor.getModel();
    if (!model) {
        return false;
    }
    return isEqual(model.uri, userDataProfileService.currentProfile.keybindingsResource);
}

registerEditorContribution(
    DEFINE_KEYBINDING_EDITOR_CONTRIB_ID,
    DefineKeybindingEditorContribution,
    EditorContributionInstantiation.AfterFirstRender
);
