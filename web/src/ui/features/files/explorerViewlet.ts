/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import '@/ui/features/files/media/explorerviewlet.css';
import { isMouseEvent } from '@/vs/base/browser/dom.js';
import { IConfigurationService } from '@/vs/platform/configuration/common/configuration.js';
import { IContextKey, IContextKeyService } from '@/vs/platform/contextkey/common/contextkey.js';
import { IContextMenuService } from '@/vs/platform/contextview/browser/contextView.js';
import { IInstantiationService } from '@/vs/platform/instantiation/common/instantiation.js';
import { ILogService } from '@/vs/platform/log/common/log.js';
import { IStorageService } from '@/vs/platform/storage/common/storage.js';
import { ITelemetryService } from '@/vs/platform/telemetry/common/telemetry.js';
import { IThemeService } from '@/vs/platform/theme/common/themeService.js';
import { IWorkspaceContextService } from '@/vs/platform/workspace/common/workspace.js';

import { ViewPane } from '@/ui/workbench/parts/views/viewPane.js';
import { ViewPaneContainer } from '@/ui/workbench/parts/views/viewPaneContainer.js';
import { IViewletViewOptions } from '@/ui/workbench/parts/views/viewsViewlet.js';
import { IViewDescriptor, IViewDescriptorService } from '@/vs/workbench/common/views.js';
import { IExtensionService } from '@/vs/workbench/services/extensions/common/extensions.js';
import { IWorkbenchLayoutService } from '@/vs/workbench/services/layout/browser/layoutService.js';
import { ExplorerViewletVisibleContext, IFilesConfiguration, VIEW_ID, VIEWLET_ID } from '@/vs/workbench/contrib/files/common/files.js';
import { ExplorerView } from '@/ui/features/files/views/explorerView.js';
import { OpenEditorsView } from '@/ui/features/files/views/openEditorsView.js';

export class ExplorerViewPaneContainer extends ViewPaneContainer {
    private viewletVisibleContextKey: IContextKey<boolean>;

    constructor(
        @IWorkbenchLayoutService layoutService: IWorkbenchLayoutService,
        @ITelemetryService telemetryService: ITelemetryService,
        @IWorkspaceContextService contextService: IWorkspaceContextService,
        @IStorageService storageService: IStorageService,
        @IConfigurationService configurationService: IConfigurationService,
        @IInstantiationService instantiationService: IInstantiationService,
        @IContextKeyService contextKeyService: IContextKeyService,
        @IThemeService themeService: IThemeService,
        @IContextMenuService contextMenuService: IContextMenuService,
        @IExtensionService extensionService: IExtensionService,
        @IViewDescriptorService viewDescriptorService: IViewDescriptorService,
        @ILogService logService: ILogService
    ) {
        super(
            VIEWLET_ID,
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

        this.viewletVisibleContextKey = ExplorerViewletVisibleContext.bindTo(contextKeyService);
        this._register(this.contextService.onDidChangeWorkspaceName((_e) => this.updateTitleArea()));
    }

    override create(parent: HTMLElement): void {
        super.create(parent);
        parent.classList.add('explorer-viewlet');
    }

    protected override createView(viewDescriptor: IViewDescriptor, options: IViewletViewOptions): ViewPane {
        if (viewDescriptor.id === VIEW_ID) {
            return this.instantiationService.createInstance(ExplorerView, {
                ...options,
                delegate: {
                    willOpenElement: (e) => {
                        if (!isMouseEvent(e)) {
                            return; // only delay when user clicks
                        }

                        const openEditorsView = this.getOpenEditorsView();
                        if (openEditorsView) {
                            let delay = 0;

                            const config = this.configurationService.getValue<IFilesConfiguration>();
                            if (config.workbench?.editor?.enablePreview) {
                                // delay open editors view when preview is enabled
                                // to accomodate for the user doing a double click
                                // to pin the editor.
                                // without this delay a double click would be not
                                // possible because the next element would move
                                // under the mouse after the first click.
                                delay = 250;
                            }

                            openEditorsView.setStructuralRefreshDelay(delay);
                        }
                    },
                    didOpenElement: (e) => {
                        if (!isMouseEvent(e)) {
                            return; // only delay when user clicks
                        }

                        const openEditorsView = this.getOpenEditorsView();
                        openEditorsView?.setStructuralRefreshDelay(0);
                    }
                }
            });
        }
        return super.createView(viewDescriptor, options);
    }

    getExplorerView(): ExplorerView {
        return <ExplorerView>this.getView(VIEW_ID);
    }

    getOpenEditorsView(): OpenEditorsView {
        return <OpenEditorsView>this.getView(OpenEditorsView.ID);
    }

    override setVisible(visible: boolean): void {
        this.viewletVisibleContextKey.set(visible);
        super.setVisible(visible);
    }

    override focus(): void {
        const explorerView = this.getView(VIEW_ID);
        if (explorerView && this.panes.every((p) => !p.isExpanded())) {
            explorerView.setExpanded(true);
        }
        if (explorerView?.isExpanded()) {
            explorerView.focus();
        } else {
            super.focus();
        }
    }
}
