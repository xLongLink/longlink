/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { toAction } from '@vswork/core/common/actions.js';
import { asPromise } from '@vswork/core/common/async.js';
import { onUnexpectedError, onUnexpectedExternalError } from '@vswork/core/common/errors.js';
import { localize } from '@vswork/core/nls.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { MANAGE_EXTENSION_COMMAND_ID } from '@vswork/platform/extensions/common/extensions.js';
import { NotificationPriority } from '@vswork/platform/notification/common/notification.js';
import { legacyExtensionLinkParsing } from '@vswork/platform/notification/common/notificationLegacy.js';
import {
    extensionNotificationTelemetry,
    NotificationActionTelemetryId,
    withNotificationActionTelemetry
} from '@vswork/platform/notification/common/notificationTelemetry.js';
import {
    IProgress,
    IProgressNotificationOptions,
    IProgressOptions,
    IProgressService,
    IProgressStep,
    ProgressLocation
} from '@vswork/platform/progress/common/progress.js';

import { extHostNamedCustomer, IExtHostContext } from '@/vs/workbench/services/extensions/common/extHostCustomers.js';
import {
    ExtHostContext,
    ExtHostProgressShape,
    IProgressOptionsDto,
    IProgressStepDto,
    MainContext,
    MainThreadProgressShape
} from '@/vs/workbench/api/common/extHost.protocol.js';

@extHostNamedCustomer(MainContext.MainThreadProgress)
export class MainThreadProgress implements MainThreadProgressShape {
    private readonly _progressService: IProgressService;
    private _progress = new Map<number, { resolve: () => void; progress: IProgress<IProgressStep> }>();
    private readonly _proxy: ExtHostProgressShape;

    constructor(
        extHostContext: IExtHostContext,
        @IProgressService progressService: IProgressService,
        @ICommandService private readonly _commandService: ICommandService
    ) {
        this._proxy = extHostContext.getProxy(ExtHostContext.ExtHostProgress);
        this._progressService = progressService;
    }

    dispose(): void {
        this._progress.forEach((handle) => handle.resolve());
        this._progress.clear();
    }

    $startProgress(handle: number, options: IProgressOptionsDto, extensionId?: string): Promise<void> {
        return asPromise(() => {
            const task = this._createTask(handle);
            let progressOptions: IProgressOptions = {
                ...options,
                legacyExtensionLinkParsing,
                telemetry:
                    options.telemetryId ??
                    extensionNotificationTelemetry(extensionId, 'progress', options.notificationId)
            };

            if (options.location === ProgressLocation.Notification && extensionId) {
                const sourceIsUrgent = extensionId === 'vscode.microsoft-authentication';
                const notificationOptions: IProgressNotificationOptions = {
                    ...progressOptions,
                    priority: sourceIsUrgent ? NotificationPriority.URGENT : NotificationPriority.DEFAULT,
                    location: ProgressLocation.Notification,
                    secondaryActions: [
                        withNotificationActionTelemetry(
                            toAction({
                                id: extensionId,
                                label: localize('manageExtension', 'Manage Extension'),
                                run: () => this._commandService.executeCommand(MANAGE_EXTENSION_COMMAND_ID, extensionId)
                            }),
                            NotificationActionTelemetryId.ManageExtension
                        )
                    ]
                };

                progressOptions = notificationOptions;
            }

            try {
                this._progressService
                    .withProgress(progressOptions, task, () => this._proxy.$acceptProgressCanceled(handle))
                    ?.catch(onUnexpectedError);
            } catch (err) {
                // the withProgress-method will throw synchronously when invoked with bad options
                // which is then an enternal/extension error
                onUnexpectedExternalError(err);
            }
        });
    }

    $progressReport(handle: number, message: IProgressStepDto): void {
        const entry = this._progress.get(handle);
        entry?.progress.report(message);
    }

    $progressEnd(handle: number): void {
        const entry = this._progress.get(handle);
        if (entry) {
            entry.resolve();
            this._progress.delete(handle);
        }
    }

    private _createTask(handle: number) {
        return (progress: IProgress<IProgressStep>) => {
            return new Promise<void>((resolve) => {
                this._progress.set(handle, { resolve, progress });
            });
        };
    }
}
