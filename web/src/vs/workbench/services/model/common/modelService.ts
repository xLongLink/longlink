/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '@vswork/core/common/uri.js';
import { IModelService } from '@vswork/editor/common/services/model.js';
import { ModelService } from '@vswork/editor/common/services/modelService.js';
import { ITextResourcePropertiesService } from '@vswork/editor/common/services/textResourceConfiguration.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { IUndoRedoService } from '@vswork/platform/undoRedo/common/undoRedo.js';

import { IPathService } from '@/vs/workbench/services/path/common/pathService.js';

export class WorkbenchModelService extends ModelService {
    constructor(
        @IConfigurationService configurationService: IConfigurationService,
        @ITextResourcePropertiesService
        resourcePropertiesService: ITextResourcePropertiesService,
        @IUndoRedoService undoRedoService: IUndoRedoService,
        @IPathService private readonly _pathService: IPathService,
        @IInstantiationService instantiationService: IInstantiationService
    ) {
        super(configurationService, resourcePropertiesService, undoRedoService, instantiationService);
    }

    protected override _schemaShouldMaintainUndoRedoElements(resource: URI) {
        return (
            super._schemaShouldMaintainUndoRedoElements(resource) ||
            resource.scheme === this._pathService.defaultUriScheme
        );
    }
}

registerSingleton(IModelService, WorkbenchModelService, InstantiationType.Delayed);
