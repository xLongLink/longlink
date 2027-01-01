/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ICodeEditor, IOverlayWidget, IOverlayWidgetPosition, OverlayWidgetPositionPreference } from '@/vs/editor/browser/editorBrowser.js';
import { FloatingClickWidget } from '@/ui/base/actions/floatingMenu.js';
import { IKeybindingService } from '@/vs/platform/keybinding/common/keybinding.js';

export class FloatingEditorClickWidget extends FloatingClickWidget implements IOverlayWidget {
    constructor(
        private editor: ICodeEditor,
        label: string,
        keyBindingAction: string | null,
        @IKeybindingService keybindingService: IKeybindingService
    ) {
        super(keybindingService.appendKeybinding(label, keyBindingAction));
    }

    getId(): string {
        return 'editor.overlayWidget.floatingClickWidget';
    }

    getPosition(): IOverlayWidgetPosition {
        return { preference: OverlayWidgetPositionPreference.BOTTOM_RIGHT_CORNER };
    }

    override render() {
        super.render();
        this.editor.addOverlayWidget(this);
    }

    override dispose(): void {
        this.editor.removeOverlayWidget(this);
        super.dispose();
    }
}
