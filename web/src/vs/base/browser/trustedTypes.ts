/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@/vs/base/common/errors.js';
import { getMonacoEnvironment } from '@/vs/base/browser/browser.js';

type TrustedTypePolicyOptions = import('trusted-types/lib/index.d.ts').TrustedTypePolicyOptions;

export function createTrustedTypesPolicy<Options extends TrustedTypePolicyOptions>(
    policyName: string,
    policyOptions?: Options
): undefined | Pick<TrustedTypePolicy, 'name' | Extract<keyof Options, keyof TrustedTypePolicyOptions>> {
    const monacoEnvironment = getMonacoEnvironment();

    if (monacoEnvironment?.createTrustedTypesPolicy) {
        try {
            return monacoEnvironment.createTrustedTypesPolicy(policyName, policyOptions);
        } catch (err) {
            onUnexpectedError(err);
            return undefined;
        }
    }
    try {
        return (
            globalThis as typeof globalThis & { trustedTypes?: TrustedTypePolicyFactory }
        ).trustedTypes?.createPolicy(policyName, policyOptions);
    } catch (err) {
        onUnexpectedError(err);
        return undefined;
    }
}
