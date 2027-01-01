/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '@vswork/core/common/lifecycle.js';
import { localize2 } from '@vswork/core/nls.js';
import { Categories } from '@vswork/platform/action/common/actionCommonCategories.js';
import { Action2, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { ILoggerService, LogLevel } from '@vswork/platform/log/common/log.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import { supportsTelemetry, TelemetryLogGroup } from '@vswork/platform/telemetry/common/telemetryUtils.js';

import { registerWorkbenchContribution2, WorkbenchPhase } from '@/vs/workbench/common/contributions.js';
import { IWorkbenchEnvironmentService } from '@/vs/workbench/services/environment/common/environmentService.js';
import { IOutputService } from '@/vs/workbench/services/output/common/output.js';

class ShowTelemetry extends Action2 {
    constructor() {
        super({
            id: 'workbench.action.showTelemetry',
            title: localize2('showTelemetry', 'Show Telemetry'),
            category: Categories.Developer,
            f1: true
        });
    }
    async run(accessor: ServicesAccessor): Promise<void> {
        const loggerService = accessor.get(ILoggerService);
        for (const logger of loggerService.getRegisteredLoggers()) {
            if (logger.group?.id === TelemetryLogGroup.id) {
                loggerService.setLogLevel(logger.resource, LogLevel.Trace);
                loggerService.setVisibility(logger.resource, true);
            }
        }
        await accessor.get(IOutputService).showChannel(TelemetryLogGroup.id);
    }
}

class TelemetryContribution extends Disposable {
    constructor(
        @IProductService product: IProductService,
        @IWorkbenchEnvironmentService environment: IWorkbenchEnvironmentService
    ) {
        super();
        if (supportsTelemetry(product, environment)) {
            this._register(registerAction2(ShowTelemetry));
        }
    }
}

registerWorkbenchContribution2(
    'workbench.contrib.telemetry.workbench',
    TelemetryContribution,
    WorkbenchPhase.AfterRestored
);
