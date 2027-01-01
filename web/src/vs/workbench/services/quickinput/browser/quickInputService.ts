/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IConfigurationService } from '@/vs/platform/configuration/common/configuration.js';
import { IContextKeyService } from '@/vs/platform/contextkey/common/contextkey.js';
import { InstantiationType, registerSingleton } from '@/vs/platform/instantiation/common/extensions.js';
import { IInstantiationService } from '@/vs/platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '@/vs/platform/keybinding/common/keybinding.js';
import { ILayoutService } from '@/vs/platform/layout/browser/layoutService.js';
import { IOpenerService } from '@/vs/platform/opener/common/opener.js';
import { IQuickInputOptions } from '@/vs/platform/quickinput/browser/quickInput.js';
import {
    IQuickInputControllerHost,
    QuickInputController
} from '@/vs/platform/quickinput/browser/quickInputController.js';
import { QuickInputService as BaseQuickInputService } from '@/vs/platform/quickinput/browser/quickInputService.js';
import { IQuickInputService } from '@/vs/platform/quickinput/common/quickInput.js';
import { IThemeService } from '@/vs/platform/theme/common/themeService.js';

import { InQuickPickContextKey } from '@/vs/workbench/browser/quickaccess.js';

export class QuickInputService extends BaseQuickInputService {
    private readonly inQuickInputContext = InQuickPickContextKey.bindTo(this.contextKeyService);

    constructor(
        @IConfigurationService configurationService: IConfigurationService,
        @IInstantiationService instantiationService: IInstantiationService,
        @IKeybindingService private readonly keybindingService: IKeybindingService,
        @IContextKeyService contextKeyService: IContextKeyService,
        @IThemeService themeService: IThemeService,
        @ILayoutService layoutService: ILayoutService,
        @IOpenerService openerService: IOpenerService
    ) {
        super(
            instantiationService,
            contextKeyService,
            themeService,
            layoutService,
            configurationService,
            openerService
        );

        this.registerListeners();
    }

    private registerListeners(): void {
        this._register(this.onShow(() => this.inQuickInputContext.set(true)));
        this._register(this.onHide(() => this.inQuickInputContext.set(false)));
    }

    protected override createController(
        host: IQuickInputControllerHost = this.layoutService,
        options?: Partial<IQuickInputOptions>
    ): QuickInputController {
        return super.createController(host, {
            ignoreFocusOut: () => !this.configurationService.getValue('workbench.quickOpen.closeOnFocusLost'),
            backKeybindingLabel: () =>
                this.keybindingService.lookupKeybinding('workbench.action.quickInputBack')?.getLabel() || undefined,
            ...options
        });
    }
}

registerSingleton(IQuickInputService, QuickInputService, InstantiationType.Delayed);
