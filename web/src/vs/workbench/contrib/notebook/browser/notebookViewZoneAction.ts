/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createDebugViewZone } from '@/ui/features/notebook/viewParts/notebookViewZones.js';
import { ServicesAccessor } from '@/vs/editor/browser/editorExtensions.js';
import { localize2 } from '@/vs/nls.js';
import { Categories } from '@/vs/platform/action/common/actionCommonCategories.js';
import { Action2, registerAction2 } from '@/vs/platform/actions/common/actions.js';
import { IsDevelopmentContext } from '@/vs/platform/contextkey/common/contextkeys.js';
import { getNotebookEditorFromEditorPane } from '@/vs/workbench/contrib/notebook/browser/notebookBrowser.js';
import { IEditorService } from '@/vs/workbench/services/editor/common/editorService.js';

class ToggleNotebookViewZoneDeveloperAction extends Action2 {
    static viewZoneIds: string[] = [];
    constructor() {
        super({
            id: 'notebook.developer.addViewZones',
            title: localize2('workbench.notebook.developer.addViewZones', 'Toggle Notebook View Zones'),
            category: Categories.Developer,
            precondition: IsDevelopmentContext,
            f1: true
        });
    }

    run(accessor: ServicesAccessor): void {
        const editorService = accessor.get(IEditorService);
        const editor = getNotebookEditorFromEditorPane(editorService.activeEditorPane);

        if (!editor) {
            return;
        }

        if (ToggleNotebookViewZoneDeveloperAction.viewZoneIds.length > 0) {
            // remove all view zones
            editor.changeViewZones((accessor) => {
                // remove all view zones in reverse order, to follow how we handle this in the prod code
                ToggleNotebookViewZoneDeveloperAction.viewZoneIds.reverse().forEach((id) => {
                    accessor.removeZone(id);
                });
                ToggleNotebookViewZoneDeveloperAction.viewZoneIds = [];
            });
        } else {
            editor.changeViewZones((accessor) => {
                const cells = editor.getCellsInRange();
                if (cells.length === 0) {
                    return;
                }

                const viewZoneIds: string[] = [];
                for (let i = 0; i < cells.length; i++) {
                    viewZoneIds.push(accessor.addZone(createDebugViewZone(i)));
                }
                ToggleNotebookViewZoneDeveloperAction.viewZoneIds = viewZoneIds;
            });
        }
    }
}

registerAction2(ToggleNotebookViewZoneDeveloperAction);
