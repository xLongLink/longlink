/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { asPromise } from '@vswork/core/common/async.js';
import * as nls from '@vswork/core/nls.js';
import { IEditor } from '@vswork/editor/common/editorCommon.js';
import { Action2, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { IQuickInputService } from '@vswork/platform/quickinput/common/quickInput.js';

import { IEditorService } from '@/vs/workbench/services/editor/common/editorService.js';
import * as Constants from '@/vs/workbench/contrib/search/common/constants.js';
import { TEXT_SEARCH_QUICK_ACCESS_PREFIX } from '@/vs/workbench/contrib/search/browser/quickTextSearch/textSearchQuickAccess.js';
import { category } from '@/vs/workbench/contrib/search/browser/searchActionsBase.js';
import { RenderableMatch } from '@/vs/workbench/contrib/search/browser/searchTreeModel/searchTreeCommon.js';
import { getSelectionTextFromEditor } from '@/vs/workbench/contrib/search/browser/searchView.js';

registerAction2(
    class TextSearchQuickAccessAction extends Action2 {
        constructor() {
            super({
                id: Constants.SearchCommandIds.QuickTextSearchActionId,
                title: nls.localize2('quickTextSearch', 'Quick Search'),
                category,
                f1: true
            });
        }

        override run(accessor: ServicesAccessor, _match: RenderableMatch | undefined) {
            return asPromise(() => {
                const quickInputService = accessor.get(IQuickInputService);
                const searchText = getSearchText(accessor) ?? '';
                quickInputService.quickAccess.show(TEXT_SEARCH_QUICK_ACCESS_PREFIX + searchText, {
                    preserveValue: !!searchText
                });
            });
        }
    }
);

function getSearchText(accessor: ServicesAccessor): string | null {
    const editorService = accessor.get(IEditorService);
    const configurationService = accessor.get(IConfigurationService);

    const activeEditor: IEditor = editorService.activeTextEditorControl as IEditor;
    if (!activeEditor) {
        return null;
    }
    if (!activeEditor.hasTextFocus()) {
        return null;
    }

    // only happen if it would also happen for the search view
    const seedSearchStringFromSelection = configurationService.getValue<boolean>(
        'editor.find.seedSearchStringFromSelection'
    );
    if (!seedSearchStringFromSelection) {
        return null;
    }

    return getSelectionTextFromEditor(false, activeEditor);
}
