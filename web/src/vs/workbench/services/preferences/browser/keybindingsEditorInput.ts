/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '@vswork/core/common/codicons.js';
import { OS } from '@vswork/core/common/platform.js';
import { ThemeIcon } from '@vswork/core/common/themables.js';
import * as nls from '@vswork/core/nls.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { registerIcon } from '@vswork/platform/theme/common/iconRegistry.js';

import { IUntypedEditorInput } from '@/vs/workbench/common/editor.js';
import { EditorInput } from '@/vs/workbench/common/editor/editorInput.js';
import { KeybindingsEditorModel } from '@/vs/workbench/services/preferences/browser/keybindingsEditorModel.js';

export interface IKeybindingsEditorSearchOptions {
    searchValue: string;
    recordKeybindings: boolean;
    sortByPrecedence: boolean;
}

const KeybindingsEditorIcon = registerIcon(
    'keybindings-editor-label-icon',
    Codicon.keyboard,
    nls.localize('keybindingsEditorLabelIcon', 'Icon of the keybindings editor label.')
);

export class KeybindingsEditorInput extends EditorInput {
    static readonly ID: string = 'workbench.input.keybindings';
    readonly keybindingsModel: KeybindingsEditorModel;

    searchOptions: IKeybindingsEditorSearchOptions | null = null;

    readonly resource = undefined;

    constructor(@IInstantiationService instantiationService: IInstantiationService) {
        super();

        this.keybindingsModel = instantiationService.createInstance(KeybindingsEditorModel, OS);
    }

    override get typeId(): string {
        return KeybindingsEditorInput.ID;
    }

    override getName(): string {
        return nls.localize('keybindingsInputName', 'Keyboard Shortcuts');
    }

    override getIcon(): ThemeIcon {
        return KeybindingsEditorIcon;
    }

    override resolve(): Promise<KeybindingsEditorModel> {
        return Promise.resolve(this.keybindingsModel);
    }

    override matches(otherInput: EditorInput | IUntypedEditorInput): boolean {
        return otherInput instanceof KeybindingsEditorInput;
    }

    override dispose(): void {
        this.keybindingsModel.dispose();

        super.dispose();
    }
}
