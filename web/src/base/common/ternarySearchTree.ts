/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { TernarySearchTree } from '@/base/common/monacoCore.js';
import type { URI } from '@/base/common/uri.js';

export { ConfigKeysIterator, PathIterator, StringIterator, TernarySearchTree, UriIterator } from '@/base/common/monacoCore.js';

export function createUriTree(resources: readonly URI[], ignorePathCasing: boolean): TernarySearchTree<URI, boolean> {
    const tree = TernarySearchTree.forUris<boolean>(() => ignorePathCasing);
    for (const resource of resources) {
        tree.set(resource, true);
    }
    return tree;
}
