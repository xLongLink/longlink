/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DragAndDropObserver, getWindow } from '@vswork/core/browser/dom.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { isWeb } from '@vswork/core/common/platform.js';
import * as nls from '@vswork/core/nls.js';
import { ILocalizedString } from '@vswork/platform/action/common/action.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IContextMenuService } from '@vswork/platform/contextview/browser/contextView.js';
import { IHoverService } from '@vswork/platform/hover/browser/hover.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';
import { ILabelService } from '@vswork/platform/label/common/label.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import { listDropOverBackground } from '@vswork/platform/theme/common/colorRegistry.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';
import {
    isTemporaryWorkspace,
    IWorkspaceContextService,
    WorkbenchState
} from '@vswork/platform/workspace/common/workspace.js';

import { ResourcesDropHandler } from '@/vs/workbench/browser/dnd.js';
import { ViewPane } from '@/vs/workbench/browser/parts/views/viewPane.js';
import { IViewletViewOptions } from '@/vs/workbench/browser/parts/views/viewsViewlet.js';
import { IViewDescriptorService } from '@/vs/workbench/common/views.js';

export class EmptyView extends ViewPane {
    static readonly ID: string = 'workbench.explorer.emptyView';
    static readonly NAME: ILocalizedString = nls.localize2('noWorkspace', 'No Folder Opened');
    private _disposed: boolean = false;

    constructor(
        options: IViewletViewOptions,
        @IThemeService themeService: IThemeService,
        @IViewDescriptorService viewDescriptorService: IViewDescriptorService,
        @IInstantiationService instantiationService: IInstantiationService,
        @IKeybindingService keybindingService: IKeybindingService,
        @IContextMenuService contextMenuService: IContextMenuService,
        @IWorkspaceContextService
        private readonly contextService: IWorkspaceContextService,
        @IConfigurationService configurationService: IConfigurationService,
        @ILabelService private labelService: ILabelService,
        @IContextKeyService contextKeyService: IContextKeyService,
        @IOpenerService openerService: IOpenerService,
        @IHoverService hoverService: IHoverService
    ) {
        super(
            options,
            keybindingService,
            contextMenuService,
            configurationService,
            contextKeyService,
            viewDescriptorService,
            instantiationService,
            openerService,
            themeService,
            hoverService
        );

        this._register(this.contextService.onDidChangeWorkbenchState(() => this.refreshTitle()));
        this._register(this.labelService.onDidChangeFormatters(() => this.refreshTitle()));
    }

    override shouldShowWelcome(): boolean {
        return true;
    }

    protected override renderBody(container: HTMLElement): void {
        super.renderBody(container);

        this._register(
            new DragAndDropObserver(container, {
                onDrop: (e) => {
                    container.style.backgroundColor = '';
                    const dropHandler = this.instantiationService.createInstance(ResourcesDropHandler, {
                        allowWorkspaceOpen: !isWeb || isTemporaryWorkspace(this.contextService.getWorkspace())
                    });
                    dropHandler.handleDrop(e, getWindow(container))?.catch(onUnexpectedError);
                },
                onDragEnter: () => {
                    const color = this.themeService.getColorTheme().getColor(listDropOverBackground);
                    container.style.backgroundColor = color ? color.toString() : '';
                },
                onDragEnd: () => {
                    container.style.backgroundColor = '';
                },
                onDragLeave: () => {
                    container.style.backgroundColor = '';
                },
                onDragOver: (e) => {
                    if (e.dataTransfer) {
                        e.dataTransfer.dropEffect = 'copy';
                    }
                }
            })
        );

        this.refreshTitle();
    }

    private refreshTitle(): void {
        if (this._disposed) {
            return;
        }

        if (this.contextService.getWorkbenchState() === WorkbenchState.WORKSPACE) {
            this.updateTitle(EmptyView.NAME.value);
        } else {
            this.updateTitle(this.title);
        }
    }

    override dispose(): void {
        this._disposed = true;
        super.dispose();
    }
}
