/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IManagedHoverTooltipMarkdownString } from '@vswork/ui/base/hover/hover.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { IMarkdownString } from '@vswork/core/common/htmlContent.js';
import { Disposable, DisposableMap, toDisposable } from '@vswork/core/common/lifecycle.js';
import { ThemeColor } from '@vswork/core/common/themables.js';
import { Command } from '@vswork/editor/common/languages.js';
import { IAccessibilityInformation } from '@vswork/platform/accessibility/common/accessibility.js';

import { extHostNamedCustomer, IExtHostContext } from '@/vs/workbench/services/extensions/common/extHostCustomers.js';
import { IStatusbarEntry, StatusbarAlignment } from '@/vs/workbench/services/statusbar/browser/statusbar.js';
import {
    ExtHostContext,
    ExtHostStatusBarShape,
    MainContext,
    MainThreadStatusBarShape,
    StatusBarItemDto
} from '@/vs/workbench/api/common/extHost.protocol.js';
import { IExtensionStatusBarItemService, StatusBarUpdateKind } from '@/vs/workbench/api/browser/statusBarExtensionPoint.js';

@extHostNamedCustomer(MainContext.MainThreadStatusBar)
export class MainThreadStatusBar extends Disposable implements MainThreadStatusBarShape {
    private readonly _proxy: ExtHostStatusBarShape;
    private readonly _entryDisposables = this._register(new DisposableMap<string>());

    constructor(
        extHostContext: IExtHostContext,
        @IExtensionStatusBarItemService
        private readonly statusbarService: IExtensionStatusBarItemService
    ) {
        super();
        this._proxy = extHostContext.getProxy(ExtHostContext.ExtHostStatusBar);

        // once, at startup read existing items and send them over
        const entries: StatusBarItemDto[] = [];
        for (const [entryId, item] of statusbarService.getEntries()) {
            entries.push(asDto(entryId, item));
        }

        this._proxy.$acceptStaticEntries(entries);

        this._register(
            statusbarService.onDidChange((e) => {
                if (e.added) {
                    this._proxy.$acceptStaticEntries([asDto(e.added[0], e.added[1])]);
                }
            })
        );

        function asDto(
            entryId: string,
            item: { entry: IStatusbarEntry; alignment: StatusbarAlignment; priority: number }
        ): StatusBarItemDto {
            return {
                entryId,
                name: item.entry.name,
                text: item.entry.text,
                tooltip: item.entry.tooltip as string | undefined,
                command:
                    typeof item.entry.command === 'string'
                        ? item.entry.command
                        : typeof item.entry.command === 'object'
                          ? item.entry.command.id
                          : undefined,
                priority: item.priority,
                alignLeft: item.alignment === StatusbarAlignment.LEFT,
                accessibilityInformation: item.entry.ariaLabel
                    ? { label: item.entry.ariaLabel, role: item.entry.role }
                    : undefined
            };
        }
    }

    $setEntry(
        entryId: string,
        id: string,
        extensionId: string | undefined,
        name: string,
        text: string,
        tooltip: IMarkdownString | string | undefined,
        hasTooltipProvider: boolean,
        command: Command | undefined,
        color: string | ThemeColor | undefined,
        backgroundColor: ThemeColor | undefined,
        alignLeft: boolean,
        priority: number | undefined,
        accessibilityInformation: IAccessibilityInformation | undefined
    ): void {
        const tooltipOrTooltipProvider = hasTooltipProvider
            ? ({
                  markdown: (cancellation: CancellationToken) => {
                      return this._proxy.$provideTooltip(entryId, cancellation);
                  },
                  markdownNotSupportedFallback: undefined
              } satisfies IManagedHoverTooltipMarkdownString)
            : tooltip;

        const kind = this.statusbarService.setOrUpdateEntry(
            entryId,
            id,
            extensionId,
            name,
            text,
            tooltipOrTooltipProvider,
            command,
            color,
            backgroundColor,
            alignLeft,
            priority,
            accessibilityInformation
        );
        if (kind === StatusBarUpdateKind.DidDefine) {
            const disposable = toDisposable(() => this.statusbarService.unsetEntry(entryId));
            this._entryDisposables.set(entryId, disposable);
        }
    }

    $disposeEntry(entryId: string) {
        this._entryDisposables.deleteAndDispose(entryId);
    }
}
