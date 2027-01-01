/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Registry } from '@/vs/platform/registry/common/platform.js';
import { IConfigurationService } from '@/vs/platform/configuration/common/configuration.js';
import {
    Extensions as ConfigurationExtensions,
    IConfigurationPropertySchema,
    IConfigurationRegistry
} from '@/vs/platform/configuration/common/configurationRegistry.js';

function getRegistry(): IConfigurationRegistry {
    return Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration);
}

function getPropertySchema(settingId: string): IConfigurationPropertySchema | undefined {
    const registry = getRegistry();
    return registry.getConfigurationProperties()[settingId] ?? registry.getExcludedConfigurationProperties()[settingId];
}

/** Whether `value` conforms to a JSON-schema `type` declaration. */
function matchesSchemaType(value: unknown, type: IConfigurationPropertySchema['type']): boolean {
    if (type === undefined) {
        return true;
    }
    if (Array.isArray(type)) {
        return type.some((candidate) => matchesSchemaType(value, candidate));
    }
    switch (type) {
        case 'boolean':
            return typeof value === 'boolean';
        case 'string':
            return typeof value === 'string';
        case 'number':
            return typeof value === 'number';
        case 'integer':
            return typeof value === 'number' && Number.isInteger(value);
        case 'array':
            return Array.isArray(value);
        case 'object':
            return typeof value === 'object' && value !== null && !Array.isArray(value);
        case 'null':
            return value === null;
        default:
            return true;
    }
}

/**
 * Resolves the *globally-scoped* value of `settingId`, ignoring any workspace or
 * folder value.
 */
export function getGlobalConfigurationValue<T>(
    configurationService: IConfigurationService,
    settingId: string
): T | undefined {
    const inspected = configurationService.inspect<T>(settingId);
    const property = getPropertySchema(settingId);
    for (const value of [inspected.policyValue, inspected.userValue, inspected.applicationValue]) {
        if (value !== undefined && matchesSchemaType(value, property?.type)) {
            return value;
        }
    }
    // Hidden experimental settings participate in the default-configuration model.
    // Other settings hidden with `included: false` have no entry there, so fall
    // back to their declared default.
    return inspected.defaultValue ?? (property?.default as T | undefined);
}
