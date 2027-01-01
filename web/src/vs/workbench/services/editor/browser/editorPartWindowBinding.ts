/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Event } from '@vswork/core/common/event.js';
import { DisposableStore, IDisposable } from '@vswork/core/common/lifecycle.js';

import { EditorInput } from '@/vs/workbench/common/editor/editorInput.js';
import { IAuxiliaryWindow } from '@/vs/workbench/services/auxiliaryWindow/browser/auxiliaryWindowService.js';
import { IContentPart, IEditorGroupsService } from '@/vs/workbench/services/editor/common/editorGroupsService.js';

/**
 * Ties the lifetime of editor parts created with `IEditorGroupsService.createEditorPart`
 * to an auxiliary window that the caller owns:
 * - closing the window is vetoed when an editor in one of the parts cannot be moved to the main part
 *   (the editor is revealed in its group so that the user can resolve it), unless `closesWithWindow` says that the
 *   editor closes with the window rather than moving, such as the chats of a chat window,
 * - once the window unloads, the parts are closed, which merges their editors into the main part; editors that
 *   cannot move there close with the parts.
 *
 * The returned disposable removes the binding without closing the parts.
 */
export function bindEditorPartsToWindow(
    window: IAuxiliaryWindow,
    parts: readonly IContentPart[],
    editorGroupsService: IEditorGroupsService,
    closesWithWindow?: (editor: EditorInput) => boolean
): IDisposable {
    const store = new DisposableStore();

    store.add(
        window.onBeforeUnload((event) => {
            const targetGroupId = editorGroupsService.mainPart.activeGroup.id;
            for (const part of parts) {
                for (const group of part.groups) {
                    for (const editor of group.editors) {
                        if (closesWithWindow?.(editor)) {
                            continue;
                        }
                        const canMoveVeto = editor.canMove(group.id, targetGroupId);
                        if (typeof canMoveVeto === 'string') {
                            group.openEditor(editor)?.catch(onUnexpectedError);
                            event.veto(canMoveVeto);
                            return;
                        }
                    }
                }
            }
        })
    );

    store.add(
        Event.once(window.onUnload)(() => {
            for (const part of parts) {
                part.forceClose(); // the window is gone: what cannot move back closes with it
            }
            store.dispose();
        })
    );

    return store;
}
