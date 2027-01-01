/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { first } from '@vswork/core/common/async.js';
import { Disposable, IDisposable, toDisposable } from '@vswork/core/common/lifecycle.js';
import { URI, UriComponents } from '@vswork/core/common/uri.js';

import { IProductService } from '@/vs/platform/product/common/productService.js';
import { IOpenURLOptions, IURLHandler, IURLService } from '@/vs/platform/url/common/url.js';

export abstract class AbstractURLService extends Disposable implements IURLService {
    declare readonly _serviceBrand: undefined;

    private handlers = new Set<IURLHandler>();

    abstract create(options?: Partial<UriComponents>): URI;

    open(uri: URI, options?: IOpenURLOptions): Promise<boolean> {
        const handlers = [...this.handlers.values()];
        return first(
            handlers.map((h) => () => h.handleURL(uri, options)),
            undefined,
            false
        ).then((val) => val || false);
    }

    registerHandler(handler: IURLHandler): IDisposable {
        this.handlers.add(handler);
        return toDisposable(() => this.handlers.delete(handler));
    }
}

export class NativeURLService extends AbstractURLService {
    constructor(@IProductService protected readonly productService: IProductService) {
        super();
    }

    create(options?: Partial<UriComponents>): URI {
        const {
            authority,
            path: initialPath,
            query,
            fragment
        } = options ? options : { authority: undefined, path: undefined, query: undefined, fragment: undefined };
        let path = initialPath;

        if (authority && path && path.indexOf('/') !== 0) {
            path = `/${path}`; // URI validation requires a path if there is an authority
        }

        return URI.from({ scheme: this.productService.urlProtocol, authority, path, query, fragment });
    }
}
