/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getActiveWindow } from '@/vs/base/browser/dom.js';
import { Event } from '@/vs/base/common/event.js';
import { DisposableStore } from '@/vs/base/common/lifecycle.js';
import { localize } from '@/vs/nls.js';
import { BrowserClipboardService as BaseBrowserClipboardService } from '@/vs/platform/clipboard/browser/clipboardService.js';
import { IClipboardService } from '@/vs/platform/clipboard/common/clipboardService.js';
import { InstantiationType, registerSingleton } from '@/vs/platform/instantiation/common/extensions.js';
import { ILayoutService } from '@/vs/platform/layout/browser/layoutService.js';
import { ILogService } from '@/vs/platform/log/common/log.js';
import { INotificationService, Severity } from '@/vs/platform/notification/common/notification.js';
import { IOpenerService } from '@/vs/platform/opener/common/opener.js';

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
