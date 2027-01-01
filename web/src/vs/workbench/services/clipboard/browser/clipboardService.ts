/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getActiveWindow } from '@vswork/core/browser/dom.js';
import { Event } from '@vswork/core/common/event.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { localize } from '@vswork/core/nls.js';
import { BrowserClipboardService as BaseBrowserClipboardService } from '@vswork/platform/clipboard/browser/clipboardService.js';
import { IClipboardService } from '@vswork/platform/clipboard/common/clipboardService.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { ILayoutService } from '@vswork/platform/layout/browser/layoutService.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { INotificationService, Severity } from '@vswork/platform/notification/common/notification.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';

import { IWorkbenchEnvironmentService } from '@/vs/workbench/services/environment/common/environmentService.js';

export class BrowserClipboardService extends BaseBrowserClipboardService {
    constructor(
        @INotificationService
        private readonly notificationService: INotificationService,
        @IOpenerService private readonly openerService: IOpenerService,
        @IWorkbenchEnvironmentService
        private readonly environmentService: IWorkbenchEnvironmentService,
        @ILogService logService: ILogService,
        @ILayoutService layoutService: ILayoutService
    ) {
        super(layoutService, logService);
    }

    override async writeText(text: string, type?: string): Promise<void> {
        this.logService.trace(
            'BrowserClipboardService#writeText called with type:',
            type,
            ' with text.length:',
            text.length
        );
        if (!!this.environmentService.extensionTestsLocationURI && typeof type !== 'string') {
            type = 'vscode-tests'; // force in-memory clipboard for tests to avoid permission issues
        }
        this.logService.trace('BrowserClipboardService#super.writeText');
        return super.writeText(text, type);
    }

    override async readText(type?: string): Promise<string> {
        this.logService.trace('BrowserClipboardService#readText called with type:', type);
        if (!!this.environmentService.extensionTestsLocationURI && typeof type !== 'string') {
            type = 'vscode-tests'; // force in-memory clipboard for tests to avoid permission issues
        }

        if (type) {
            this.logService.trace('BrowserClipboardService#super.readText');
            return super.readText(type);
        }

        try {
            const readText = await getActiveWindow().navigator.clipboard.readText();
            this.logService.trace('BrowserClipboardService#readText with readText.length:', readText.length);
            return readText;
        } catch {
            return new Promise<string>((resolve) => {
                // Inform user about permissions problem (https://github.com/microsoft/vscode/issues/112089)
                const listener = new DisposableStore();
                const handle = this.notificationService.prompt(
                    Severity.Error,
                    localize(
                        'clipboardError',
                        "Unable to read from the browser's clipboard. Please make sure you have granted access for this website to read from the clipboard."
                    ),
                    [
                        {
                            label: localize('retry', 'Retry'),
                            run: async () => {
                                listener.dispose();
                                resolve(await this.readText(type));
                            }
                        },
                        {
                            label: localize('learnMore', 'Learn More'),
                            run: () => this.openerService.open('https://go.microsoft.com/fwlink/?linkid=2151362')
                        }
                    ],
                    { sticky: true }
                );

                // Always resolve the promise once the notification closes
                listener.add(Event.once(handle.onDidClose)(() => resolve('')));
            });
        }
    }
}

registerSingleton(IClipboardService, BrowserClipboardService, InstantiationType.Delayed);
