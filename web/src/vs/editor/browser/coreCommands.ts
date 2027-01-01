/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ICommandMetadata } from '@vswork/platform/commands/common/commands.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';

import { Handler } from '@/vs/editor/common/editorCommon.js';
import * as editingCommands from '@/vs/editor/browser/coreEditingCommands.js';
import * as navigationCommands from '@/vs/editor/browser/coreNavigationCommands.js';
import { Command } from '@/vs/editor/browser/editorExtensions.js';
import { ICodeEditorService } from '@/vs/editor/browser/services/codeEditorService.js';

export { CoreEditorCommand, NavigationCommandRevealType } from '@/vs/editor/browser/coreCommandBase.js';
export * as EditorScroll_ from '@/vs/editor/browser/editorScroll.js';
export * as RevealLine_ from '@/vs/editor/browser/revealLine.js';
export const CoreNavigationCommands = navigationCommands;
export const CoreEditingCommands = editingCommands;

function registerCommand<T extends Command>(command: T): T {
    command.register();
    return command;
}

/**
 * A command that will invoke a command on the focused editor.
 */
class EditorHandlerCommand extends Command {
    private readonly _handlerId: string;

    constructor(id: string, handlerId: string, metadata?: ICommandMetadata) {
        super({ id: id, precondition: undefined, metadata });
        this._handlerId = handlerId;
    }

    public runCommand(accessor: ServicesAccessor, args: unknown): void {
        const editor = accessor.get(ICodeEditorService).getFocusedCodeEditor();
        if (!editor) {
            return;
        }

        editor.trigger('keyboard', this._handlerId, args);
    }
}

function registerOverwritableCommand(handlerId: string, metadata?: ICommandMetadata): void {
    registerCommand(new EditorHandlerCommand('default:' + handlerId, handlerId));
    registerCommand(new EditorHandlerCommand(handlerId, handlerId, metadata));
}

registerOverwritableCommand(Handler.Type, {
    description: `Type`,
    args: [{ name: 'args', schema: { type: 'object', required: ['text'], properties: { text: { type: 'string' } } } }]
});
registerOverwritableCommand(Handler.ReplacePreviousChar);
registerOverwritableCommand(Handler.CompositionType);
registerOverwritableCommand(Handler.CompositionStart);
registerOverwritableCommand(Handler.CompositionEnd);
registerOverwritableCommand(Handler.Paste);
registerOverwritableCommand(Handler.Cut);
