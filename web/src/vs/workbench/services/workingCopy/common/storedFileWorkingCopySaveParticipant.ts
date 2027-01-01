/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { raceCancellation } from '@vswork/core/common/async.js';
import { CancellationToken, CancellationTokenSource } from '@vswork/core/common/cancellation.js';
import { CancellationError, isCancellationError } from '@vswork/core/common/errors.js';
import { Disposable, IDisposable, toDisposable } from '@vswork/core/common/lifecycle.js';
import { LinkedList } from '@vswork/core/common/linkedList.js';
import { localize } from '@vswork/core/nls.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { NotificationPriority } from '@vswork/platform/notification/common/notification.js';
import { NotificationTelemetryId } from '@vswork/platform/notification/common/notificationTelemetry.js';
import {
    IProgress,
    IProgressService,
    IProgressStep,
    ProgressLocation
} from '@vswork/platform/progress/common/progress.js';

import { IStoredFileWorkingCopy, IStoredFileWorkingCopyModel } from '@/vs/workbench/services/workingCopy/common/storedFileWorkingCopy.js';
import {
    IStoredFileWorkingCopySaveParticipant,
    IStoredFileWorkingCopySaveParticipantContext
} from '@/vs/workbench/services/workingCopy/common/workingCopyFileService.js';

export class StoredFileWorkingCopySaveParticipant extends Disposable {
    private readonly saveParticipants = new LinkedList<IStoredFileWorkingCopySaveParticipant>();

    get length(): number {
        return this.saveParticipants.size;
    }

    constructor(
        @ILogService private readonly logService: ILogService,
        @IProgressService private readonly progressService: IProgressService
    ) {
        super();
    }

    addSaveParticipant(participant: IStoredFileWorkingCopySaveParticipant): IDisposable {
        const remove = this.saveParticipants.push(participant);

        return toDisposable(() => remove());
    }

    async participate(
        workingCopy: IStoredFileWorkingCopy<IStoredFileWorkingCopyModel>,
        context: IStoredFileWorkingCopySaveParticipantContext,
        progress: IProgress<IProgressStep>,
        token: CancellationToken
    ): Promise<void> {
        const cts = new CancellationTokenSource(token);

        // undoStop before participation
        workingCopy.model?.pushStackElement();

        // report to the "outer" progress
        progress.report({ message: localize('saveParticipants1', 'Running Code Actions and Formatters...') });

        let bubbleCancel = false;

        // create an "inner" progress to allow to skip over long running save participants
        await this.progressService.withProgress(
            {
                telemetry: NotificationTelemetryId.WorkingCopySaveParticipants,
                priority: NotificationPriority.URGENT,
                location: ProgressLocation.Notification,
                cancellable: localize('skip', 'Skip'),
                delay: workingCopy.isDirty() ? 5000 : 3000
            },
            async (progress) => {
                const participants = Array.from(this.saveParticipants).sort((a, b) => {
                    const aValue = a.ordinal ?? 0;
                    const bValue = b.ordinal ?? 0;
                    return aValue - bValue;
                });

                for (const saveParticipant of participants) {
                    if (cts.token.isCancellationRequested || workingCopy.isDisposed()) {
                        break;
                    }

                    try {
                        const promise = saveParticipant.participate(workingCopy, context, progress, cts.token);
                        await raceCancellation(promise, cts.token);
                    } catch (err) {
                        if (!isCancellationError(err)) {
                            this.logService.error(err as Error);
                        } else if (!cts.token.isCancellationRequested) {
                            // we see a cancellation error BUT the token didn't signal it
                            // this means the participant wants the save operation to be cancelled
                            cts.cancel();
                            bubbleCancel = true;
                        }
                    }
                }
            },
            () => {
                cts.cancel();
            }
        );

        // undoStop after participation
        workingCopy.model?.pushStackElement();

        cts.dispose();

        if (bubbleCancel) {
            throw new CancellationError();
        }
    }

    override dispose(): void {
        this.saveParticipants.clear();

        super.dispose();
    }
}
