/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Schemas } from '@vswork/core/common/network.js';
import { URI } from '@vswork/core/common/uri.js';

/**
 * Helper for creating and parsing browser view URIs.
 */
export const BrowserViewUri = {
    scheme: Schemas.vscodeBrowser,

    /**
     * Creates a resource URI for a browser view with the given ID.
     */
    forId(id: string): URI {
        return URI.from({ scheme: BrowserViewUri.scheme, path: `/${id}` });
    },

    /**
     * Parses a browser view resource URI to extract the ID.
     */
    parse(resource: URI): { id: string } | undefined {
        if (resource.scheme !== BrowserViewUri.scheme) {
            return undefined;
        }

        // Remove leading slash if present
        const id = resource.path.startsWith('/') ? resource.path.substring(1) : resource.path;
        if (!id) {
            return undefined;
        }

        return { id };
    },

    /**
     * Extracts the ID from a browser view resource URI.
     */
    getId(resource: URI): string | undefined {
        return BrowserViewUri.parse(resource)?.id;
    }
};
