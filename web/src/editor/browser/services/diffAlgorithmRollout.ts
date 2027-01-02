/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '@/base/common/uri.js';
import { ITextResourceConfigurationService } from '@/editor/common/services/textResourceConfiguration.js';

/**
 * Settings that switch a caller from its old diff algorithm to `@vscode/diff`.
 * Registered in `editorConfigurationSchema.ts`.
 */
const diffPackageSettingIds = {
    dirtyDiff: 'editor.dirtyDiff.useDiffPackage',
    minimalEdits: 'editor.minimalEdits.useDiffPackage'
};

export function useDiffPackage(
    configuration: ITextResourceConfigurationService,
    resource: URI,
    caller: keyof typeof diffPackageSettingIds
): boolean {
    return configuration.getValue<boolean>(resource, diffPackageSettingIds[caller]) === true;
}
