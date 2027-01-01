/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '@/vs/base/common/lifecycle.js';
import { localize } from '@/vs/nls.js';
import { Position } from '@/vs/editor/common/core/position.js';
import { AccessibleViewProviderId, IAccessibleViewService } from '@/vs/platform/accessibility/browser/accessibleView.js';
import { IConfigurationService } from '@/vs/platform/configuration/common/configuration.js';
import { IInstantiationService } from '@/vs/platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '@/vs/platform/keybinding/common/keybinding.js';
import { AccessibilityCommandId } from '@/vs/workbench/contrib/accessibility/common/accessibilityCommands.js';
import { AccessibilityVerbositySettingId } from '@/vs/workbench/contrib/accessibility/browser/accessibilityConfiguration.js';
import { AccessibleView, AccesibleViewContentProvider } from '@/ui/features/accessibility/accessibleView.js';

export class AccessibleViewService extends Disposable implements IAccessibleViewService {
    declare readonly _serviceBrand: undefined;
    private _accessibleView: AccessibleView | undefined;

    constructor(
        @IInstantiationService
        private readonly _instantiationService: IInstantiationService,
        @IConfigurationService
        private readonly _configurationService: IConfigurationService,
        @IKeybindingService private readonly _keybindingService: IKeybindingService
    ) {
        super();
    }

    show(provider: AccesibleViewContentProvider, position?: Position): void {
        if (!this._accessibleView) {
            this._accessibleView = this._register(this._instantiationService.createInstance(AccessibleView));
        }
        this._accessibleView.show(provider, undefined, undefined, position);
    }
    configureKeybindings(unassigned: boolean): void {
        this._accessibleView?.configureKeybindings(unassigned);
    }
    openHelpLink(): void {
        this._accessibleView?.openHelpLink();
    }
    showLastProvider(id: AccessibleViewProviderId): void {
        this._accessibleView?.showLastProvider(id);
    }
    next(): void {
        this._accessibleView?.next();
    }
    previous(): void {
        this._accessibleView?.previous();
    }
    goToSymbol(): void {
        this._accessibleView?.goToSymbol();
    }
    getOpenAriaHint(verbositySettingKey: AccessibilityVerbositySettingId): string | null {
        if (!this._configurationService.getValue(verbositySettingKey)) {
            return null;
        }
        const keybinding = this._keybindingService
            .lookupKeybinding(AccessibilityCommandId.OpenAccessibleView)
            ?.getAriaLabel();
        let hint: string | null;
        if (keybinding) {
            hint = localize('acessibleViewHint', 'Inspect this in the accessible view with {0}', keybinding);
        } else {
            hint = localize(
                'acessibleViewHintNoKbEither',
                'Inspect this in the accessible view via the command Open Accessible View which is currently not triggerable via keybinding.'
            );
        }
        return hint;
    }
    disableHint(): void {
        this._accessibleView?.disableHint();
    }
    showAccessibleViewHelp(): void {
        this._accessibleView?.showAccessibleViewHelp();
    }
    getPosition(id: AccessibleViewProviderId): Position | undefined {
        return this._accessibleView?.getPosition(id) ?? undefined;
    }
    getLastPosition(): Position | undefined {
        const lastLine = this._accessibleView?.editorWidget.getModel()?.getLineCount();
        return lastLine !== undefined && lastLine > 0 ? new Position(lastLine, 1) : undefined;
    }
    setPosition(position: Position, reveal?: boolean, select?: boolean): void {
        this._accessibleView?.setPosition(position, reveal, select);
    }
    navigateToCodeBlock(type: 'next' | 'previous'): void {
        this._accessibleView?.navigateToCodeBlock(type);
    }
}
