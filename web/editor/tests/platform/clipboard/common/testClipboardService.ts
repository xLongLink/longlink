/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@vswork/core/common/async.js';
import { URI } from '@vswork/core/common/uri.js';

import { IClipboardService } from '../../../../../src/vs/platform/clipboard/common/clipboardService.js';

export class TestClipboardService implements IClipboardService {
    readImage(): Promise<Uint8Array> {
        throw new Error('Method not implemented.');
    }

    private image: Uint8Array | undefined = undefined;

    async writeImage(data: Uint8Array | Promise<Uint8Array>): Promise<void> {
        this.image = await data;
    }

    /**
     * The image most recently written with {@link writeImage}.
     */
    get writtenImage(): Uint8Array | undefined {
        return this.image;
    }

    _serviceBrand: undefined;

    private text: string | undefined = undefined;

    triggerPaste(): Promise<void> | undefined {
        return Promise.resolve();
    }

    writeText(text: string, _type?: string): Promise<void> {
        return asPromise(() => {
            this.text = text;
        });
    }

    readText(_type?: string): Promise<string> {
        return asPromise(() => {
            return this.text ?? '';
        });
    }

    private findText: string | undefined = undefined;

    readFindText(): Promise<string> {
        return asPromise(() => {
            return this.findText ?? '';
        });
    }

    writeFindText(text: string): Promise<void> {
        return asPromise(() => {
            this.findText = text;
        });
    }

    private resources: URI[] | undefined = undefined;

    writeResources(resources: URI[]): Promise<void> {
        return asPromise(() => {
            this.resources = resources;
        });
    }

    readResources(): Promise<URI[]> {
        return asPromise(() => {
            return this.resources ?? [];
        });
    }

    hasResources(): Promise<boolean> {
        return asPromise(() => {
            return Array.isArray(this.resources) && this.resources.length > 0;
        });
    }
}
