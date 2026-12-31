/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { KeyCode, KeyMod } from '@vswork/core/common/keyCodes.js';
import * as nls from '@vswork/core/nls.js';
import { ICodeEditor } from '@vswork/editor/browser/editorBrowser.js';
import { EditorAction, registerEditorAction, ServicesAccessor } from '@vswork/editor/browser/editorExtensions.js';
import { EditorContextKeys } from '@vswork/editor/common/editorContextKeys.js';
import { ILanguageFeaturesService } from '@vswork/editor/common/services/languageFeatures.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { ContextKeyExpr } from '@vswork/platform/contextkey/common/contextkey.js';
import { KeybindingWeight } from '@vswork/platform/keybinding/common/keybindingsRegistry.js';
import { INotificationService } from '@vswork/platform/notification/common/notification.js';

registerEditorAction(
    class FormatDocumentMultipleAction extends EditorAction {
        constructor() {
            super({
                id: 'editor.action.formatDocument.none',
                label: nls.localize2('formatDocument.label.multiple', 'Format Document'),
                precondition: ContextKeyExpr.and(
                    EditorContextKeys.writable,
                    EditorContextKeys.hasDocumentFormattingProvider.toNegated()
                ),
                kbOpts: {
                    kbExpr: EditorContextKeys.editorTextFocus,
                    primary: KeyMod.Shift | KeyMod.Alt | KeyCode.KeyF,
                    linux: { primary: KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyI },
                    weight: KeybindingWeight.EditorContrib
                }
            });
        }

        async run(accessor: ServicesAccessor, editor: ICodeEditor): Promise<void> {
            if (!editor.hasModel()) {
                return;
            }

            const commandService = accessor.get(ICommandService);
            const notificationService = accessor.get(INotificationService);
            const languageFeaturesService = accessor.get(ILanguageFeaturesService);

            const model = editor.getModel();
            const formatterCount = languageFeaturesService.documentFormattingEditProvider.all(model).length;

            if (formatterCount > 1) {
                return commandService.executeCommand('editor.action.formatDocument.multiple');
            } else if (formatterCount === 1) {
                return commandService.executeCommand('editor.action.formatDocument');
            } else if (model.isTooLargeForSyncing()) {
                notificationService.warn(
                    nls.localize('too.large', 'This file cannot be formatted because it is too large')
                );
            } else {
                const langName = model.getLanguageId();
                const message = nls.localize(
                    'no.provider',
                    "There is no formatter for '{0}' files installed.",
                    langName
                );
                notificationService.warn(message);
            }
        }
    }
);
