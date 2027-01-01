/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { VSBuffer, VSBufferReadable, VSBufferReadableStream } from '@vswork/core/common/buffer.js';
import { URI } from '@vswork/core/common/uri.js';
import { IFileStatWithMetadata, IWriteFileOptions } from '@vswork/platform/files/common/files.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';

import { IElevatedFileService } from '@/vs/workbench/services/files/common/elevatedFileService.js';

export class BrowserElevatedFileService implements IElevatedFileService {
    readonly _serviceBrand: undefined;

    isSupported(_resource: URI): boolean {
        // Saving elevated is currently not supported in web for as
        // long as we have no generic support from the file service
        // (https://github.com/microsoft/vscode/issues/48659)
        return false;
    }

    writeFileElevated(
        _resource: URI,
        _value: VSBuffer | VSBufferReadable | VSBufferReadableStream,
        _options?: IWriteFileOptions
    ): Promise<IFileStatWithMetadata> {
        return Promise.reject(new Error('Unsupported'));
    }
}

registerSingleton(IElevatedFileService, BrowserElevatedFileService, InstantiationType.Delayed);
