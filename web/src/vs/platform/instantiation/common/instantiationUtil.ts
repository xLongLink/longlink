/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ServiceIdentifier } from '@/vs/platform/instantiation/common/instantiation.js';

export const serviceIds = new Map<string, ServiceIdentifier<unknown>>();

export const DI_TARGET = '$di$target';
export const DI_DEPENDENCIES = '$di$dependencies';

export function getServiceDependencies(ctor: DI_TARGET_OBJ): { id: ServiceIdentifier<unknown>; index: number }[] {
    return ctor[DI_DEPENDENCIES] || [];
}

export type DI_TARGET_OBJ = {
    readonly name: string;
    [DI_TARGET]?: DI_TARGET_OBJ;
    [DI_DEPENDENCIES]?: { id: ServiceIdentifier<unknown>; index: number }[];
};
