/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { ILabelService } from '@vswork/platform/label/common/label.js';
import { IQuickInputService } from '@vswork/platform/quickinput/common/quickInput.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';
import { IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';

import { IEditorService } from '@/vs/workbench/services/editor/common/editorService.js';
import { IExtensionService } from '@/vs/workbench/services/extensions/common/extensions.js';
import { IPathService } from '@/vs/workbench/services/path/common/pathService.js';
import { IConfigurationResolverService } from '@/vs/workbench/services/configurationResolver/common/configurationResolver.js';
import { BaseConfigurationResolverService } from '@/vs/workbench/services/configurationResolver/browser/baseConfigurationResolverService.js';

export class ConfigurationResolverService extends BaseConfigurationResolverService {
    constructor(
        @IEditorService editorService: IEditorService,
        @IConfigurationService configurationService: IConfigurationService,
        @ICommandService commandService: ICommandService,
        @IWorkspaceContextService workspaceContextService: IWorkspaceContextService,
        @IQuickInputService quickInputService: IQuickInputService,
        @ILabelService labelService: ILabelService,
        @IPathService pathService: IPathService,
        @IExtensionService extensionService: IExtensionService,
        @IStorageService storageService: IStorageService
    ) {
        super(
            { getAppRoot: () => undefined, getExecPath: () => undefined },
            Promise.resolve(Object.create(null) as Record<string, string>),
            editorService,
            configurationService,
            commandService,
            workspaceContextService,
            quickInputService,
            labelService,
            pathService,
            extensionService,
            storageService
        );
    }
}

registerSingleton(IConfigurationResolverService, ConfigurationResolverService, InstantiationType.Delayed);
