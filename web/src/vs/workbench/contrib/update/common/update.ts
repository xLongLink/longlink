/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ContextKeyExpr, RawContextKey } from '@vswork/platform/contextkey/common/contextkey.js';

import { InEditorZenModeContext, MenuBarVisibleContext } from '@/vs/workbench/common/contextkeys.js';

export const UpdateTitleBarContext = new RawContextKey<boolean>('updateTitleBar', false);
export const UpdateTitleBarChatInProgressContext = new RawContextKey<boolean>(
    'updateTitleBarChatRequestInProgress',
    false
);

export const UpdateTitleBarEditorVisibleContext = ContextKeyExpr.and(
    UpdateTitleBarContext,
    InEditorZenModeContext.negate(),
    ContextKeyExpr.not('inDebugMode'),
    UpdateTitleBarChatInProgressContext.negate()
)!;

export const UpdateGlobalActivityBadgeVisibleContext = ContextKeyExpr.or(
    UpdateTitleBarEditorVisibleContext.negate(),
    MenuBarVisibleContext.negate(),
    ContextKeyExpr.notEquals('config.workbench.activityBar.location', 'top')
)!;
