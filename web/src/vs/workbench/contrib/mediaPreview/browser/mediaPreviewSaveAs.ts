/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isEqual } from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import { IFileDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { IFileService } from '@vswork/platform/files/common/files.js';

import { ISaveOptions } from '@/vs/workbench/common/editor.js';

/**
 * Implements Save As for media previews, which can't modify the file: asks for a destination and
 * copies the file there.
 *
 * @returns The destination, or `undefined` if the user cancelled.
 */
export async function saveMediaFileAs(
    resource: URI,
    fileService: IFileService,
    fileDialogService: IFileDialogService,
    options: ISaveOptions | undefined
): Promise<URI | undefined> {
    const target = await fileDialogService.pickFileToSave(resource, options?.availableFileSystems);
    if (!target) {
        return undefined;
    }

    if (!isEqual(target, resource)) {
        // The save dialog already confirmed replacing an existing file
        await fileService.copy(resource, target, true);
    }
    return target;
}
