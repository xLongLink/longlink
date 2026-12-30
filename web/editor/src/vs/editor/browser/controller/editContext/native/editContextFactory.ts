/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export function supportsEditContext(
    window: object
): window is { EditContext: new (options?: EditContextInit) => EditContext } {
    return 'EditContext' in window && typeof window.EditContext === 'function';
}

export const EditContext = {
    /**
     * Create an edit context.
     */
    create(window: Window, options?: EditContextInit): EditContext {
        if (!supportsEditContext(window)) {
            throw new TypeError('EditContext is not supported');
        }
        return new window.EditContext(options);
    }
};
