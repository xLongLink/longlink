/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from '@vswork/core/nls.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IContextMenuService } from '@vswork/platform/contextview/browser/contextView.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';
import { IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';

import { ViewPaneContainer } from '@/vs/workbench/browser/parts/views/viewPaneContainer.js';
import { IViewDescriptorService } from '@/vs/workbench/common/views.js';
import { IExtensionService } from '@/vs/workbench/services/extensions/common/extensions.js';
import { IWorkbenchLayoutService } from '@/vs/workbench/services/layout/browser/layoutService.js';
import { Testing } from '@/vs/workbench/contrib/testing/common/constants.js';

export class TestingViewPaneContainer extends ViewPaneContainer {
    constructor(
        @IWorkbenchLayoutService layoutService: IWorkbenchLayoutService,
        @ITelemetryService telemetryService: ITelemetryService,
        @IInstantiationService instantiationService: IInstantiationService,
        @IContextMenuService contextMenuService: IContextMenuService,
        @IThemeService themeService: IThemeService,
        @IStorageService storageService: IStorageService,
        @IConfigurationService configurationService: IConfigurationService,
        @IExtensionService extensionService: IExtensionService,
        @IWorkspaceContextService contextService: IWorkspaceContextService,
        @IViewDescriptorService viewDescriptorService: IViewDescriptorService,
        @ILogService logService: ILogService
    ) {
        super(
            Testing.ViewletId,
            { mergeViewWithContainerWhenSingleView: true },
            instantiationService,
            configurationService,
            layoutService,
            contextMenuService,
            telemetryService,
            extensionService,
            themeService,
            storageService,
            contextService,
            viewDescriptorService,
            logService
        );
    }

    override create(parent: HTMLElement): void {
        super.create(parent);
        parent.classList.add('testing-view-pane');
    }

    override getOptimalWidth(): number {
        return 400;
    }

    override getTitle(): string {
        return localize('testing', 'Testing');
    }
}
