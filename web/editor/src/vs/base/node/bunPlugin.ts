/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface IBunPluginBuilder {
    onResolve(
        options: { filter: RegExp },
        resolve: (args: {
            path: string;
            importer: string;
            resolveDir: string;
            kind: string;
        }) => { path: string; namespace?: string } | undefined
    ): void;
    onLoad(
        options: { filter: RegExp; namespace: string },
        load: (args: { path: string }) => { loader: 'object'; exports: object } | { loader: 'js'; contents: string }
    ): void;
}
