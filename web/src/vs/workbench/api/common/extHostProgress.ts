/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken, CancellationTokenSource } from '@vswork/core/common/cancellation.js';
import { throttle } from '@vswork/core/common/decorators.js';
import { onUnexpectedExternalError } from '@vswork/core/common/errors.js';
import { IExtensionDescription } from '@vswork/platform/extensions/common/extensions.js';
import { createDecorator } from '@vswork/platform/instantiation/common/instantiation.js';
import { INotificationSource } from '@vswork/platform/notification/common/notification.js';
import { NotificationTelemetryId } from '@vswork/platform/notification/common/notificationTelemetry.js';
import { Progress } from '@vswork/platform/progress/common/progress.js';
import { ProgressOptions } from 'vscode';

import { checkProposedApiEnabled } from '@/vs/workbench/services/extensions/common/extensions.js';
import { ExtHostProgressShape, IProgressStepDto, MainContext, MainThreadProgressShape } from '@/vs/workbench/api/common/extHost.protocol.js';
import { IExtHostRpcService } from '@/vs/workbench/api/common/extHostRpcService.js';
import { ProgressLocation } from '@/vs/workbench/api/common/extHostTypeConverters.js';

export type IExtHostProgress = ExtHostProgress;
export const IExtHostProgress = createDecorator<IExtHostProgress>('IExtHostProgress');

export class ExtHostProgress implements ExtHostProgressShape {
    declare readonly _serviceBrand: undefined;

    private _proxy: MainThreadProgressShape;
    private _handles: number = 0;
    private _mapHandleToCancellationSource: Map<number, CancellationTokenSource> = new Map();

    constructor(@IExtHostRpcService extHostRpc: IExtHostRpcService) {
        this._proxy = extHostRpc.getProxy(MainContext.MainThreadProgress);
    }

    async withProgress<R>(
        extension: IExtensionDescription,
        options: ProgressOptions,
        task: (progress: Progress<IProgressStepDto>, token: CancellationToken) => PromiseLike<R>
    ): Promise<R> {
        const handle = this._handles++;
        const { title, location, cancellable, notificationId } = options;
        const source = { label: extension.displayName || extension.name, id: extension.identifier.value };
        if (notificationId !== undefined) {
            checkProposedApiEnabled(extension, 'notificationTelemetry');
        }

        this._proxy
            .$startProgress(
                handle,
                { location: ProgressLocation.from(location), title, source, cancellable, notificationId },
                !extension.isUnderDevelopment ? extension.identifier.value : undefined
            )
            .catch(onUnexpectedExternalError);
        return this._withProgress(handle, task, !!cancellable);
    }

    async withProgressFromSource<R>(
        source: string | INotificationSource,
        options: ProgressOptions,
        task: (progress: Progress<IProgressStepDto>, token: CancellationToken) => PromiseLike<R>,
        telemetryId?: NotificationTelemetryId
    ): Promise<R> {
        const handle = this._handles++;
        const { title, location, cancellable } = options;

        this._proxy
            .$startProgress(
                handle,
                { location: ProgressLocation.from(location), title, source, cancellable, telemetryId },
                undefined
            )
            .catch(onUnexpectedExternalError);
        return this._withProgress(handle, task, !!cancellable);
    }

    private _withProgress<R>(
        handle: number,
        task: (progress: Progress<IProgressStepDto>, token: CancellationToken) => PromiseLike<R>,
        cancellable: boolean
    ): PromiseLike<R> {
        let source: CancellationTokenSource | undefined;
        if (cancellable) {
            source = new CancellationTokenSource();
            this._mapHandleToCancellationSource.set(handle, source);
        }

        const progressEnd = (handle: number): void => {
            this._proxy.$progressEnd(handle);
            this._mapHandleToCancellationSource.delete(handle);
            source?.dispose();
        };

        let p: PromiseLike<R>;

        try {
            p = task(
                new ProgressCallback(this._proxy, handle),
                cancellable && source ? source.token : CancellationToken.None
            );
        } catch (err) {
            progressEnd(handle);
            throw err;
        }

        p.then(
            (_result) => progressEnd(handle),
            (_err) => progressEnd(handle)
        );
        return p;
    }

    public $acceptProgressCanceled(handle: number): void {
        const source = this._mapHandleToCancellationSource.get(handle);
        if (source) {
            source.cancel();
            this._mapHandleToCancellationSource.delete(handle);
        }
    }
}

function mergeProgress(result: IProgressStepDto, currentValue: IProgressStepDto): IProgressStepDto {
    result.message = currentValue.message;
    if (typeof currentValue.increment === 'number') {
        if (typeof result.increment === 'number') {
            result.increment += currentValue.increment;
        } else {
            result.increment = currentValue.increment;
        }
    }

    return result;
}

class ProgressCallback extends Progress<IProgressStepDto> {
    constructor(
        private _proxy: MainThreadProgressShape,
        private _handle: number
    ) {
        super((p) => this.throttledReport(p));
    }

    @throttle(
        100,
        (result: IProgressStepDto, currentValue: IProgressStepDto) => mergeProgress(result, currentValue),
        () => Object.create(null) as IProgressStepDto
    )
    throttledReport(p: IProgressStepDto): void {
        this._proxy.$progressReport(this._handle, p);
    }
}
