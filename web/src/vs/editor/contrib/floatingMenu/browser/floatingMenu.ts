/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { FloatingEditorToolbarWidget } from '@/ui/editor/floatingMenu/floatingEditorToolbarWidget.js';
import { Disposable } from '@/vs/base/common/lifecycle.js';
import { autorun, constObservable, derived } from '@/vs/base/common/observable.js';
import { IMenuService, MenuId } from '@/vs/platform/actions/common/actions.js';
import { IInstantiationService } from '@/vs/platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '@/vs/platform/keybinding/common/keybinding.js';

import { ICodeEditor, OverlayWidgetPositionPreference } from '@/vs/editor/browser/editorBrowser.js';
import { observableCodeEditor } from '@/vs/editor/browser/observableCodeEditor.js';
import { IEditorContribution } from '@/vs/editor/common/editorCommon.js';

export class FloatingEditorToolbar extends Disposable implements IEditorContribution {
    static readonly ID = 'editor.contrib.floatingToolbar';

    constructor(
        editor: ICodeEditor,
        @IInstantiationService instantiationService: IInstantiationService,
        @IKeybindingService _keybindingService: IKeybindingService,
        @IMenuService _menuService: IMenuService
    ) {
        super();

        const editorObs = this._register(observableCodeEditor(editor));
        const editorUriObs = derived((reader) => editorObs.model.read(reader)?.uri);

        // Widget
        const widget = this._register(
            instantiationService.createInstance(
                FloatingEditorToolbarWidget,
                MenuId.EditorContent,
                editor.contextKeyService,
                editorUriObs
            )
        );

        // Render widget
        this._register(
            autorun((reader) => {
                const hasActions = widget.hasActions.read(reader);
                if (!hasActions) {
                    return;
                }

                // Overlay widget
                reader.store.add(
                    editorObs.createOverlayWidget({
                        allowEditorOverflow: false,
                        domNode: widget.element,
                        minContentWidthInPx: constObservable(0),
                        position: constObservable({ preference: OverlayWidgetPositionPreference.BOTTOM_RIGHT_CORNER })
                    })
                );
            })
        );
    }
}
