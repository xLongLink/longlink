/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from '@/nls.js';

import { IEnvironmentService } from '@/platform/environment/common/environment.js';
import { LoggerGroup } from '@/platform/log/common/log.js';
import { IProductService } from '@/platform/product/common/productService.js';
import {
    ICustomEndpointTelemetryService,
    ITelemetryData,
    ITelemetryEndpoint,
    ITelemetryService,
    TelemetryLevel
} from '@/platform/telemetry/common/telemetry.js';

/**
 * A special class used to denoting a telemetry value which should not be clean.
 * This is because that value is "Trusted" not to contain identifiable information such as paths.
 * NOTE: This is used as an API type as well, and should not be changed.
 */
export class TelemetryTrustedValue<T> {
    // This is merely used as an identifier as the instance will be lost during serialization over the exthost
    public readonly isTrustedTelemetryValue = true;
    constructor(public readonly value: T) {}
}

export class NullTelemetryServiceShape implements ITelemetryService {
    declare readonly _serviceBrand: undefined;
    readonly telemetryLevel = TelemetryLevel.NONE;
    readonly sessionId = 'someValue.sessionId';
    readonly machineId = 'someValue.machineId';
    readonly sqmId = 'someValue.sqmId';
    readonly devDeviceId = 'someValue.devDeviceId';
    readonly firstSessionDate = 'someValue.firstSessionDate';
    readonly sendErrorTelemetry = false;
    publicLog() {}
    publicLog2() {}
    publicLogError() {}
    publicLogError2() {}
    setCommonProperty() {}
}

export const NullTelemetryService = new NullTelemetryServiceShape();

export class NullEndpointTelemetryService implements ICustomEndpointTelemetryService {
    _serviceBrand: undefined;

    publicLog(_endpoint: ITelemetryEndpoint, _eventName: string, _data?: ITelemetryData): void {}

    publicLogError(_endpoint: ITelemetryEndpoint, _errorEventName: string, _data?: ITelemetryData): void {}
}

export const telemetryLogId = 'telemetry';
export const TelemetryLogGroup: LoggerGroup = { id: telemetryLogId, name: localize('telemetryLogName', 'Telemetry') };

/* __GDPR__FRAGMENT__
	"URIDescriptor" : {
		"mimeType" : { "classification": "SystemMetaData", "purpose": "FeatureInsight" },
		"scheme": { "classification": "SystemMetaData", "purpose": "FeatureInsight" },
		"ext": { "classification": "SystemMetaData", "purpose": "FeatureInsight" },
		"path": { "classification": "SystemMetaData", "purpose": "FeatureInsight" }
	}
*/
export interface URIDescriptor {
    mimeType?: string;
    scheme?: string;
    ext?: string;
    path?: string;
}

/**
 * Determines whether or not we support logging telemetry.
 * This checks if the product is capable of collecting telemetry but not whether or not it can send it
 * This returns true if `--disable-telemetry` wasn't used, the product.json allows for telemetry, and we're not testing an extension
 * If false telemetry is disabled throughout the product
 * @param productService
 * @param environmentService
 * @returns false - telemetry is completely disabled, true - telemetry is logged locally, but may not be sent
 */
export function supportsTelemetry(productService: IProductService, environmentService: IEnvironmentService): boolean {
    // If it's OSS and telemetry isn't disabled via the CLI we will allow it for logging only purposes
    if (!environmentService.isBuilt && !environmentService.disableTelemetry) {
        return true;
    }
    return !(environmentService.disableTelemetry || !productService.enableTelemetry);
}
