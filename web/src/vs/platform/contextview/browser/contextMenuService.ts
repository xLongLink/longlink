/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IContextMenuDelegate } from '@vswork/core/browser/contextmenu.js';
import { ModifierKeyEmitter } from '@vswork/core/browser/dom.js';
import { IAction, Separator } from '@vswork/core/common/actions.js';
import { Emitter } from '@vswork/core/common/event.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';

import { getFlatContextMenuActions } from '@/vs/platform/actions/browser/menuEntryActionViewItem.js';
import { IMenuService, MenuId } from '@/vs/platform/actions/common/actions.js';
import { IContextKeyService } from '@/vs/platform/contextkey/common/contextkey.js';
import { IKeybindingService } from '@/vs/platform/keybinding/common/keybinding.js';
import { INotificationService } from '@/vs/platform/notification/common/notification.js';
import { ITelemetryService } from '@/vs/platform/telemetry/common/telemetry.js';
import { ContextMenuHandler, IContextMenuHandlerOptions } from '@/vs/platform/contextview/browser/contextMenuHandler.js';
import { IContextMenuMenuDelegate, IContextMenuService, IContextViewService } from '@/vs/platform/contextview/browser/contextView.js';

export class ContextMenuService extends Disposable implements IContextMenuService {
    declare readonly _serviceBrand: undefined;

    private _contextMenuHandler: ContextMenuHandler | undefined = undefined;
    private get contextMenuHandler(): ContextMenuHandler {
        if (!this._contextMenuHandler) {
            this._contextMenuHandler = new ContextMenuHandler(
                this.contextViewService,
                this.telemetryService,
                this.notificationService,
                this.keybindingService
            );
        }

        return this._contextMenuHandler;
    }

    private readonly _onDidShowContextMenu = this._store.add(new Emitter<void>());
    readonly onDidShowContextMenu = this._onDidShowContextMenu.event;

    private readonly _onDidHideContextMenu = this._store.add(new Emitter<void>());
    readonly onDidHideContextMenu = this._onDidHideContextMenu.event;

    constructor(
        @ITelemetryService private readonly telemetryService: ITelemetryService,
        @INotificationService
        private readonly notificationService: INotificationService,
        @IContextViewService
        private readonly contextViewService: IContextViewService,
        @IKeybindingService private readonly keybindingService: IKeybindingService,
        @IMenuService private readonly menuService: IMenuService,
        @IContextKeyService private readonly contextKeyService: IContextKeyService
    ) {
        super();
    }

    configure(options: IContextMenuHandlerOptions): void {
        this.contextMenuHandler.configure(options);
    }

    // ContextMenu

    showContextMenu(delegate: IContextMenuDelegate | IContextMenuMenuDelegate): void {
        delegate = ContextMenuMenuDelegate.transform(delegate, this.menuService, this.contextKeyService);

        const didShow = this.contextMenuHandler.showContextMenu({
            ...delegate,
            onHide: (didCancel) => {
                delegate.onHide?.(didCancel);

                ModifierKeyEmitter.getInstance().resetKeyStatus();
                this._onDidHideContextMenu.fire();
            }
        });
        if (didShow) {
            this._onDidShowContextMenu.fire();
        }
    }
}

export const ContextMenuMenuDelegate = {
    transform(
        delegate: IContextMenuDelegate | IContextMenuMenuDelegate,
        menuService: IMenuService,
        globalContextKeyService: IContextKeyService
    ): IContextMenuDelegate {
        if (!('menuId' in delegate && delegate.menuId instanceof MenuId)) {
            return delegate as IContextMenuDelegate;
        }
        const { menuId, menuActionOptions, contextKeyService } = delegate;
        return {
            ...delegate,
            getActions: () => {
                let target: IAction[] = [];
                if (menuId) {
                    const menu = menuService.getMenuActions(
                        menuId,
                        contextKeyService ?? globalContextKeyService,
                        menuActionOptions
                    );
                    target = getFlatContextMenuActions(menu);
                }
                if (!delegate.getActions) {
                    return target;
                } else {
                    return Separator.join(delegate.getActions(), target);
                }
            }
        };
    }
};
