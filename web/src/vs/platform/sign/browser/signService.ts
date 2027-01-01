/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { importAMDNodeModule, resolveAmdNodeModulePath } from '@vswork/core/amdX.js';
import { WindowIntervalTimer } from '@vswork/core/browser/dom.js';
import { mainWindow } from '@vswork/core/browser/window.js';
import { memoize } from '@vswork/core/common/decorators.js';

import { IProductService } from '@/vs/platform/product/common/productService.js';
import { AbstractSignService, IVsdaValidator } from '@/vs/platform/sign/common/abstractSignService.js';
import { ISignService } from '@/vs/platform/sign/common/sign.js';

type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

declare const vsda_web: {
    default(moduleOrPath?: InitInput | Promise<InitInput>): Promise<unknown>;
    sign(saltedMessage: string): string;
    validator: new () => IVsdaValidator & { free(): void };
};

const KEY_SIZE = 32;
const IV_SIZE = 16;
const STEP_SIZE = KEY_SIZE + IV_SIZE;

export class SignService extends AbstractSignService implements ISignService {
    constructor(@IProductService private readonly productService: IProductService) {
        super();
    }
    protected override getValidator(): Promise<IVsdaValidator> {
        return this.vsda().then((vsda) => {
            const v = new vsda.validator();
            return {
                createNewMessage: (arg) => v.createNewMessage(arg),
                validate: (arg) => v.validate(arg),
                dispose: () => v.free()
            };
        });
    }

    protected override signValue(arg: string): Promise<string> {
        return this.vsda().then((vsda) => vsda.sign(arg));
    }

    @memoize
    private async vsda(): Promise<typeof vsda_web> {
        const checkInterval = new WindowIntervalTimer();
        let [wasm] = await Promise.all([
            this.getWasmBytes(),
            new Promise<void>((resolve, reject) => {
                importAMDNodeModule('vsda', 'rust/web/vsda.js').then(() => resolve(), reject);

                // todo@connor4312: there seems to be a bug(?) in vscode-loader with
                // require() not resolving in web once the script loads, so check manually
                checkInterval.cancelAndSet(
                    () => {
                        if (typeof vsda_web !== 'undefined') {
                            resolve();
                        }
                    },
                    50,
                    mainWindow
                );
            }).finally(() => checkInterval.dispose())
        ]);

        const keyBytes = new TextEncoder().encode(this.productService.serverLicense?.join('\n') || '');
        for (let i = 0; i + STEP_SIZE < keyBytes.length; i += STEP_SIZE) {
            const key = await crypto.subtle.importKey(
                'raw',
                keyBytes.slice(i + IV_SIZE, i + IV_SIZE + KEY_SIZE),
                { name: 'AES-CBC' },
                false,
                ['decrypt']
            );
            wasm = await crypto.subtle.decrypt({ name: 'AES-CBC', iv: keyBytes.slice(i, i + IV_SIZE) }, key, wasm);
        }

        await vsda_web.default(wasm);

        return vsda_web;
    }

    private async getWasmBytes(): Promise<ArrayBuffer> {
        const url = resolveAmdNodeModulePath('vsda', 'rust/web/vsda_bg.wasm');
        const response = await fetch(url);
        if (!response.ok) {
            throw new Error('error loading vsda');
        }

        return response.arrayBuffer();
    }
}
