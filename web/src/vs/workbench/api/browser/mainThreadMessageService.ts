/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IAction, toAction } from '@vswork/core/common/actions.js';
import { Event } from '@vswork/core/common/event.js';
import { IDisposable } from '@vswork/core/common/lifecycle.js';
import Severity from '@vswork/core/common/severity.js';
import * as nls from '@vswork/core/nls.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IDialogService, IPromptButton } from '@vswork/platform/dialogs/common/dialogs.js';
import { MANAGE_EXTENSION_COMMAND_ID } from '@vswork/platform/extensions/common/extensions.js';
import {
    INotificationService,
    INotificationSource,
    NotificationPriority
} from '@vswork/platform/notification/common/notification.js';
import { legacyExtensionLinkParsing } from '@vswork/platform/notification/common/notificationLegacy.js';
import {
    extensionNotificationTelemetry,
    NotificationActionTelemetryId,
    withNotificationActionTelemetry
} from '@vswork/platform/notification/common/notificationTelemetry.js';

import { IExtensionService } from '@/vs/workbench/services/extensions/common/extensions.js';
import { extHostNamedCustomer, IExtHostContext } from '@/vs/workbench/services/extensions/common/extHostCustomers.js';
import { MainContext, MainThreadMessageOptions, MainThreadMessageServiceShape } from '@/vs/workbench/api/common/extHost.protocol.js';

@extHostNamedCustomer(MainContext.MainThreadMessageService)
export class MainThreadMessageService implements MainThreadMessageServiceShape {
    private extensionsListener: IDisposable;

    constructor(
        extHostContext: IExtHostContext,
        @INotificationService
        private readonly _notificationService: INotificationService,
        @ICommandService private readonly _commandService: ICommandService,
        @IDialogService private readonly _dialogService: IDialogService,
        @IExtensionService extensionService: IExtensionService
    ) {
        this.extensionsListener = extensionService.onDidChangeExtensions((e) => {
            for (const extension of e.removed) {
                this._notificationService.removeFilter(extension.identifier.value);
            }
        });
    }

    dispose(): void {
        this.extensionsListener.dispose();
    }

    $showMessage(
        severity: Severity,
        message: string,
        options: MainThreadMessageOptions,
        commands: { title: string; isCloseAffordance: boolean; handle: number }[]
    ): Promise<number | undefined> {
        if (options.modal) {
            return this._showModalMessage(severity, message, options.detail, commands, options.useCustom);
        } else {
            return this._showMessage(severity, message, commands, options);
        }
    }

    private _showMessage(
        severity: Severity,
        message: string,
        commands: { title: string; isCloseAffordance: boolean; handle: number }[],
        options: MainThreadMessageOptions
    ): Promise<number | undefined> {
        return new Promise<number | undefined>((resolve) => {
            const primaryActions: IAction[] = commands.map((command) =>
                withNotificationActionTelemetry(
                    toAction({
                        id: `_extension_message_handle_${command.handle}`,
                        label: command.title,
                        enabled: true,
                        run: () => {
                            resolve(command.handle);
                            return Promise.resolve();
                        }
                    }),
                    { extensionButtonIndex: command.handle }
                )
            );

            let source: string | INotificationSource | undefined;
            let sourceIsUrgent = false;
            if (options.source) {
                source = { label: options.source.label, id: options.source.identifier.value };
                sourceIsUrgent = source.id === 'vscode.microsoft-authentication';
            }

            if (!source) {
                source = nls.localize('defaultSource', 'Extension');
            }

            const secondaryActions: IAction[] = [];
            if (options.source) {
                secondaryActions.push(
                    withNotificationActionTelemetry(
                        toAction({
                            id: options.source.identifier.value,
                            label: nls.localize('manageExtension', 'Manage Extension'),
                            run: () => {
                                return this._commandService.executeCommand(
                                    MANAGE_EXTENSION_COMMAND_ID,
                                    options.source!.identifier.value
                                );
                            }
                        }),
                        NotificationActionTelemetryId.ManageExtension
                    )
                );
            }

            const messageHandle = this._notificationService.notify({
                telemetry: extensionNotificationTelemetry(
                    options.source?.identifier.value,
                    'message',
                    options.notificationId
                ),
                severity,
                message,
                legacyExtensionLinkParsing,
                actions: { primary: primaryActions, secondary: secondaryActions },
                source,
                priority: sourceIsUrgent ? NotificationPriority.URGENT : NotificationPriority.DEFAULT,
                sticky: sourceIsUrgent
            });

            // if promise has not been resolved yet, now is the time to ensure a return value
            // otherwise if already resolved it means the user clicked one of the buttons
            Event.once(messageHandle.onDidClose)(() => {
                resolve(undefined);
            });
        });
    }

    private async _showModalMessage(
        severity: Severity,
        message: string,
        detail: string | undefined,
        commands: { title: string; isCloseAffordance: boolean; handle: number }[],
        useCustom?: boolean
    ): Promise<number | undefined> {
        const buttons: IPromptButton<number>[] = [];
        let cancelButton: IPromptButton<number | undefined> | undefined = undefined;

        for (const command of commands) {
            const button: IPromptButton<number> = { label: command.title, run: () => command.handle };

            if (command.isCloseAffordance) {
                cancelButton = button;
            } else {
                buttons.push(button);
            }
        }

        if (!cancelButton) {
            if (buttons.length > 0) {
                cancelButton = { label: nls.localize('cancel', 'Cancel'), run: () => undefined };
            } else {
                cancelButton = {
                    label: nls.localize({ key: 'ok', comment: ['&& denotes a mnemonic'] }, '&&OK'),
                    run: () => undefined
                };
            }
        }

        const { result } = await this._dialogService.prompt({
            type: severity,
            message,
            detail,
            buttons,
            cancelButton,
            custom: useCustom
        });

        return result;
    }
}
