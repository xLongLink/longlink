/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';

import product from '../../product.json' with { type: 'json' };

/**
 * Inject build-time configuration before bundling strips the placeholder comments.
 */
export function fileContentMapperPlugin(version: string, commit: string | undefined, date: string) {
    const configuration = JSON.stringify({ ...product, version, commit, date }).slice(1, -1);
    const marker = '/*BUILD->INSERT_PRODUCT_CONFIGURATION*/';
    return {
        name: 'file-content-mapper',
        setup(build: Bun.PluginBuilder) {
            build.onLoad({ filter: /\/(product|bootstrap-meta)\.ts$/ }, async ({ path }) => {
                const contents = await fs.promises.readFile(path, 'utf-8');
                if (contents.includes(marker)) {
                    return { contents: contents.replace(marker, () => configuration), loader: 'ts' };
                }
                return undefined;
            });
        }
    };
}
