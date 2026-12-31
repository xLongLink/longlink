/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IDisposable } from '@vswork/core/common/lifecycle.js';
import { isWindows } from '@vswork/core/common/platform.js';
import { URI } from '@vswork/core/common/uri.js';
import { IModelService } from '@vswork/editor/common/services/model.js';
import { ModelService } from '@vswork/editor/common/services/modelService.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { MockContextKeyService } from '@vswork/platform/tests/keybinding/common/mockKeybindingService.js';
import { TestThemeService } from '@vswork/platform/tests/theme/common/testThemeService.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';

import { INotebookEditorService } from '../../../../../../src/vs/workbench/contrib/notebook/browser/services/notebookEditorService.js';
import { NotebookEditorWidgetService } from '../../../../../../src/vs/workbench/contrib/notebook/browser/services/notebookEditorServiceImpl.js';
import { ISearchResult } from '../../../../../../src/vs/workbench/contrib/search/browser/searchTreeModel/searchTreeCommon.js';
import { IEditorGroupsService } from '../../../../../../src/vs/workbench/services/editor/common/editorGroupsService.js';
import { IEditorService } from '../../../../../../src/vs/workbench/services/editor/common/editorService.js';
import { IFileMatch } from '../../../../../../src/vs/workbench/services/search/common/search.js';
import { TestEditorGroupsService, TestEditorService } from '../../../browser/workbenchTestServices.js';

export function createFileUriFromPathFromRoot(path?: string): URI {
    const rootName = getRootName();
    if (path) {
        return URI.file(`${rootName}${path}`);
    } else {
        if (isWindows) {
            return URI.file(`${rootName}/`);
        } else {
            return URI.file(rootName);
        }
    }
}

export function getRootName(): string {
    if (isWindows) {
        return 'c:';
    } else {
        return '';
    }
}

export function stubModelService(
    instantiationService: TestInstantiationService,
    addDisposable: (e: IDisposable) => void
): IModelService {
    instantiationService.stub(IThemeService, new TestThemeService());
    const config = new TestConfigurationService();
    void config.setUserConfiguration('search', { searchOnType: true });
    instantiationService.stub(IConfigurationService, config);
    const modelService = instantiationService.createInstance(ModelService);
    addDisposable(modelService);
    return modelService;
}

export function stubNotebookEditorService(
    instantiationService: TestInstantiationService,
    addDisposable: (e: IDisposable) => void
): INotebookEditorService {
    instantiationService.stub(IEditorGroupsService, new TestEditorGroupsService());
    instantiationService.stub(IContextKeyService, new MockContextKeyService());
    const es = new TestEditorService();
    addDisposable(es);
    instantiationService.stub(IEditorService, es);
    const notebookEditorWidgetService = instantiationService.createInstance(NotebookEditorWidgetService);
    addDisposable(notebookEditorWidgetService);
    return notebookEditorWidgetService;
}

export function addToSearchResult(searchResult: ISearchResult, allRaw: IFileMatch[], searchInstanceID = '') {
    searchResult.add(allRaw, searchInstanceID, false);
}
