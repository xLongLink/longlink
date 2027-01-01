/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@/vs/base/common/async.js';
import { Disposable } from '@/vs/base/common/lifecycle.js';
import { URI } from '@/vs/base/common/uri.js';

import { IOpenerService } from '@/vs/platform/opener/common/opener.js';

export const NullOpenerService = Object.freeze<IOpenerService>({
    _serviceBrand: undefined,
    registerOpener() {
        return Disposable.None;
    },
    registerValidator() {
        return Disposable.None;
    },
    registerExternalUriResolver() {
        return Disposable.None;
    },
    setDefaultExternalOpener() {},
    registerExternalOpener() {
        return Disposable.None;
    },
    open() {
        return Promise.resolve(false);
    },
    resolveExternalUri(uri: URI) {
        return asPromise(() => {
            return { resolved: uri, dispose() {} };
        });
    }
});
