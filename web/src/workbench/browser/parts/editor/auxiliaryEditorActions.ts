/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getActiveWindow } from '@/base/browser/dom.js';
import { asPromise } from '@/base/common/async.js';
import { Codicon } from '@/base/common/codicons.js';
import { Emitter } from '@/base/common/event.js';
import { markAsSingleton } from '@/base/common/lifecycle.js';
import { localize, localize2 } from '@/nls.js';
import { Categories } from '@/platform/action/common/actionCommonCategories.js';
import { Action2, MenuId, registerAction2 } from '@/platform/actions/common/actions.js';
import { ContextKeyExpr } from '@/platform/contextkey/common/contextkey.js';
import {
    IsAuxiliaryWindowContext,
    IsAuxiliaryWindowFocusedContext,
    IsCompactTitleBarContext
} from '@/workbench/common/contextkeys.js';

export const compactWindowEmitter = markAsSingleton(new Emitter<{ windowId: number; compact: boolean | 'toggle' }>());

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: 'workbench.action.toggleCompactAuxiliaryWindow',
                title: localize2('toggleCompactAuxiliaryWindow', 'Toggle Window Compact Mode'),
                category: Categories.View,
                f1: true,
                precondition: IsAuxiliaryWindowFocusedContext
            });
        }

        override run(): Promise<void> {
            return asPromise(() => {
                compactWindowEmitter.fire({ windowId: getActiveWindow().vscodeWindowId, compact: 'toggle' });
            });
        }
    }
);

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: 'workbench.action.enableCompactAuxiliaryWindow',
                title: localize('enableCompactAuxiliaryWindow', 'Turn On Compact Mode'),
                icon: Codicon.screenFull,
                menu: {
                    id: MenuId.LayoutControlMenu,
                    when: ContextKeyExpr.and(IsCompactTitleBarContext.toNegated(), IsAuxiliaryWindowContext),
                    order: 0,
                    group: 'navigation'
                }
            });
        }

        override run(): Promise<void> {
            return asPromise(() => {
                compactWindowEmitter.fire({ windowId: getActiveWindow().vscodeWindowId, compact: true });
            });
        }
    }
);

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: 'workbench.action.disableCompactAuxiliaryWindow',
                title: localize('disableCompactAuxiliaryWindow', 'Turn Off Compact Mode'),
                icon: Codicon.screenNormal,
                menu: {
                    id: MenuId.LayoutControlMenu,
                    when: ContextKeyExpr.and(IsCompactTitleBarContext, IsAuxiliaryWindowContext),
                    order: 0,
                    group: 'navigation'
                }
            });
        }

        override run(): Promise<void> {
            return asPromise(() => {
                compactWindowEmitter.fire({ windowId: getActiveWindow().vscodeWindowId, compact: false });
            });
        }
    }
);
