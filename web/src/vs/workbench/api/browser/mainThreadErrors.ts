/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError, SerializedError, transformErrorFromSerialization } from '@vswork/core/common/errors.js';

import { extHostNamedCustomer } from '@/vs/workbench/services/extensions/common/extHostCustomers.js';
import { MainContext, MainThreadErrorsShape } from '@/vs/workbench/api/common/extHost.protocol.js';

@extHostNamedCustomer(MainContext.MainThreadErrors)
export class MainThreadErrors implements MainThreadErrorsShape {
    dispose(): void {
        //
    }

    $onUnexpectedError(err: unknown): void {
        if ((err as SerializedError | undefined)?.$isError) {
            err = transformErrorFromSerialization(err as SerializedError);
        }
        onUnexpectedError(err);
    }
}
