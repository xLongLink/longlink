/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { IReference } from '@vswork/core/common/lifecycle.js';
import { isFunction } from '@vswork/core/common/types.js';

export const GPULifecycle = {
    async requestDevice(fallback?: (message: string) => void): Promise<IReference<GPUDevice>> {
        try {
            if (!navigator.gpu) {
                throw new Error('This browser does not support WebGPU');
            }
            const adapter = (await navigator.gpu.requestAdapter())!;
            if (!adapter) {
                throw new Error('This browser supports WebGPU but it appears to be disabled');
            }
            return wrapDestroyableInDisposable(await adapter.requestDevice());
        } catch (e) {
            if (fallback) {
                fallback(e instanceof Error ? e.message : String(e));
            }
            throw e;
        }
    },

    createBuffer(
        device: GPUDevice,
        descriptor: GPUBufferDescriptor,
        initialValues?: Float32Array | (() => Float32Array)
    ): IReference<GPUBuffer> {
        const buffer = device.createBuffer(descriptor);
        if (initialValues) {
            device.queue.writeBuffer(
                buffer,
                0,
                (isFunction(initialValues) ? initialValues() : initialValues) as Float32Array<ArrayBuffer>
            );
        }
        return wrapDestroyableInDisposable(buffer);
    },

    createTexture(device: GPUDevice, descriptor: GPUTextureDescriptor): IReference<GPUTexture> {
        return wrapDestroyableInDisposable(device.createTexture(descriptor));
    }
};

function wrapDestroyableInDisposable<T extends { destroy(): void }>(value: T): IReference<T> {
    return { object: value, dispose: () => value.destroy() };
}
