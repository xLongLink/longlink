/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mainWindow } from '@/base/browser/window.js';
import { Emitter, Event } from '@/base/common/event.js';
import { Disposable, toDisposable } from '@/base/common/lifecycle.js';
import { InstantiationType, registerSingleton } from '@/platform/instantiation/common/extensions.js';

import { IHostColorSchemeService } from '@/workbench/services/themes/common/hostColorSchemeService.js';
import { IBrowserWorkbenchEnvironmentService } from '@/workbench/services/environment/browser/environmentService.js';

export class BrowserHostColorSchemeService extends Disposable implements IHostColorSchemeService {
    declare readonly _serviceBrand: undefined;

    private readonly _onDidSchemeChangeEvent = this._register(new Emitter<void>());
    private readonly prefersLight = mainWindow.matchMedia('(prefers-color-scheme: light)');
    private readonly prefersDark = mainWindow.matchMedia('(prefers-color-scheme: dark)');
    private readonly forcedColors = mainWindow.matchMedia('(forced-colors: active)');

    constructor(@IBrowserWorkbenchEnvironmentService private readonly environment: IBrowserWorkbenchEnvironmentService) {
        super();

        const changed = () => this._onDidSchemeChangeEvent.fire();
        for (const source of [this.prefersDark, this.forcedColors, environment.options?.platformAccount]) {
            if (!source) continue;
            source.addEventListener('change', changed);
            this._register(toDisposable(() => source.removeEventListener('change', changed)));
        }
    }

    get onDidChangeColorScheme(): Event<void> {
        return this._onDidSchemeChangeEvent.event;
    }

    get dark(): boolean {
        const theme = this.environment.options?.platformAccount?.user?.theme;
        if (theme && theme !== 'system') return theme === 'dark';
        return !this.prefersLight.matches && this.prefersDark.matches;
    }

    get highContrast(): boolean {
        return this.forcedColors.matches;
    }
}

registerSingleton(IHostColorSchemeService, BrowserHostColorSchemeService, InstantiationType.Delayed);
