/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { bufferToStream, VSBuffer } from '@vswork/core/common/buffer.js';
import { Event } from '@vswork/core/common/event.js';
import { isWeb } from '@vswork/core/common/platform.js';
import * as resources from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import { IRequestOptions } from '@vswork/core/parts/request/common/request.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';

import { IEnvironmentService } from '../../../../../src/vs/platform/environment/common/environment.js';
import {
    ExtensionGalleryManifestStatus,
    ExtensionGalleryResourceType,
    IExtensionGalleryManifestService
} from '../../../../../src/vs/platform/extensionManagement/common/extensionGalleryManifest.js';
import { ExtensionResourceLoaderService } from '../../../../../src/vs/platform/extensionResourceLoader/common/extensionResourceLoaderService.js';
import { IFileService } from '../../../../../src/vs/platform/files/common/files.js';
import { NullLogService } from '../../../../../src/vs/platform/log/common/log.js';
import product from '../../../../../src/vs/platform/product/common/product.js';
import { IProductService } from '../../../../../src/vs/platform/product/common/productService.js';
import { IRequestService } from '../../../../../src/vs/platform/request/common/request.js';
import { InMemoryStorageService } from '../../../../../src/vs/platform/storage/common/storage.js';
import { TestConfigurationService } from '../../configuration/common/testConfigurationService.js';

suite('ExtensionResourceLoaderService', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    test('authorizes marketplace theme resources on the private origin', async () => {
        const resourceUrlTemplate = 'https://marketplace.example.com/{publisher}/{name}/{version}/{path}';
        const manifestService: IExtensionGalleryManifestService = {
            _serviceBrand: undefined,
            extensionGalleryManifestStatus: ExtensionGalleryManifestStatus.Available,
            onDidChangeExtensionGalleryManifestStatus: Event.None,
            onDidChangeExtensionGalleryManifest: Event.None,
            getExtensionGalleryManifest: () =>
                asPromise(() => ({
                    version: '1.0',
                    resources: [{ id: resourceUrlTemplate, type: ExtensionGalleryResourceType.ExtensionResourceUri }],
                    capabilities: { extensionQuery: {} }
                })),
            getAccessToken: (targetUrl) =>
                asPromise(() =>
                    URI.parse(targetUrl).authority === 'marketplace.example.com' ? 'resource-token' : undefined
                )
        };
        let requestOptions: IRequestOptions | undefined;
        const requestService = new (class extends mock<IRequestService>() {
            override request(options: IRequestOptions) {
                return asPromise(() => {
                    requestOptions = options;
                    return { res: { statusCode: 200, headers: {} }, stream: bufferToStream(VSBuffer.fromString('{}')) };
                });
            }
        })();
        const productService: IProductService = { _serviceBrand: undefined, ...product };
        const clientName = `${productService.applicationName}${isWeb ? '-web' : ''}`;
        const service = disposables.add(
            new ExtensionResourceLoaderService(
                new (class extends mock<IFileService>() {})(),
                disposables.add(new InMemoryStorageService()),
                productService,
                new (class extends mock<IEnvironmentService>() {})(),
                new TestConfigurationService(),
                manifestService,
                requestService,
                new NullLogService()
            )
        );

        const extensionLocation = await service.getExtensionGalleryResourceURL({
            publisher: 'publisher',
            name: 'extension',
            version: '1.0.0'
        });
        assert.ok(extensionLocation);
        const packageJson = resources.joinPath(extensionLocation, 'package.json');
        await service.readExtensionResource(packageJson);

        assert.deepStrictEqual(
            {
                url: requestOptions?.url,
                authorization: requestOptions?.headers?.Authorization,
                clientName: requestOptions?.headers?.['X-Client-Name'],
                clientVersion: requestOptions?.headers?.['X-Client-Version']
            },
            {
                url: packageJson.toString(),
                authorization: 'Bearer resource-token',
                clientName,
                clientVersion: productService.version
            }
        );
    });
});
