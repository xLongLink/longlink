/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';
import { ILayoutService } from '@vswork/platform/layout/browser/layoutService.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import { IQuickInputOptions } from '@vswork/platform/quickinput/browser/quickInput.js';
import {
    IQuickInputControllerHost,
    QuickInputController
} from '@vswork/platform/quickinput/browser/quickInputController.js';
import { QuickInputService as BaseQuickInputService } from '@vswork/platform/quickinput/browser/quickInputService.js';
import { IQuickInputService } from '@vswork/platform/quickinput/common/quickInput.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';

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
