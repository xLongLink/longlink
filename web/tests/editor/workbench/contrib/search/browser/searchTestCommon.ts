/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IDisposable } from '@/base/common/lifecycle.js';
import { isWindows } from '@/base/common/platform.js';
import { URI } from '@/base/common/uri.js';
import { IModelService } from '@/editor/common/services/model.js';
import { ModelService } from '@/editor/common/services/modelService.js';
import { IConfigurationService } from '@/platform/configuration/common/configuration.js';
import { IContextKeyService } from '@/platform/contextkey/common/contextkey.js';
import { TestConfigurationService } from '@web/tests/editor/platform/configuration/common/testConfigurationService.js';
import { TestInstantiationService } from '@web/tests/editor/platform/instantiation/common/instantiationServiceMock.js';
import { MockContextKeyService } from '@web/tests/editor/platform/keybinding/common/mockKeybindingService.js';
import { TestThemeService } from '@web/tests/editor/platform/theme/common/testThemeService.js';
import { IThemeService } from '@/platform/theme/common/themeService.js';

import { INotebookEditorService } from '@/workbench/contrib/notebook/browser/services/notebookEditorService.js';
import { NotebookEditorWidgetService } from '@/workbench/contrib/notebook/browser/services/notebookEditorServiceImpl.js';
import { ISearchResult } from '@/workbench/contrib/search/browser/searchTreeModel/searchTreeCommon.js';
import { IEditorGroupsService } from '@/workbench/services/editor/common/editorGroupsService.js';
import { IEditorService } from '@/workbench/services/editor/common/editorService.js';
import { IFileMatch } from '@/workbench/services/search/common/search.js';
import { TestEditorGroupsService, TestEditorService } from '@web/tests/editor/workbench/browser/workbenchTestServices.js';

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
