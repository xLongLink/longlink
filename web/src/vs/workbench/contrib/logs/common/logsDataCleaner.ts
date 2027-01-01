/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Promises } from '@vswork/core/common/async.js';
import { handleAsync, onUnexpectedError } from '@vswork/core/common/errors.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { basename, dirname } from '@vswork/core/common/resources.js';
import { IFileService } from '@vswork/platform/files/common/files.js';

import { IWorkbenchEnvironmentService } from '@/vs/workbench/services/environment/common/environmentService.js';
import { ILifecycleService } from '@/vs/workbench/services/lifecycle/common/lifecycle.js';

export class LogsDataCleaner extends Disposable {
    constructor(
        @IWorkbenchEnvironmentService
        private readonly environmentService: IWorkbenchEnvironmentService,
        @IFileService private readonly fileService: IFileService,
        @ILifecycleService private readonly lifecycleService: ILifecycleService
    ) {
        super();
        this.cleanUpOldLogsSoon();
    }

    private cleanUpOldLogsSoon(): void {
        let handle: ReturnType<typeof setTimeout> | undefined = setTimeout(
            handleAsync(async () => {
                handle = undefined;
                const stat = await this.fileService.resolve(dirname(this.environmentService.logsHome));
                if (stat.children) {
                    const currentLog = basename(this.environmentService.logsHome);
                    const allSessions = stat.children.filter(
                        (stat) => stat.isDirectory && /^\d{8}T\d{6}$/.test(stat.name)
                    );
                    const oldSessions = allSessions.sort().filter((d, _i) => d.name !== currentLog);
                    const toDelete = oldSessions.slice(0, Math.max(0, oldSessions.length - 49));
                    Promises.settled(
                        toDelete.map((stat) => this.fileService.del(stat.resource, { recursive: true }))
                    )?.catch(onUnexpectedError);
                }
            }),
            10 * 1000
        );
        this._register(
            this.lifecycleService.onWillShutdown(() => {
                if (handle) {
                    clearTimeout(handle);
                    handle = undefined;
                }
            })
        );
    }
}
