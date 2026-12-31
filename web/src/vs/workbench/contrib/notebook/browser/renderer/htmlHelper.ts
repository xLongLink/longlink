/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export const ttPolicy =
    typeof window !== 'undefined'
        ? window.trustedTypes?.createPolicy('notebookRenderer', {
              createHTML: (value: string) => value,
              createScript: (value: string) => value
          })
        : undefined;

export function setHtml(element: { innerHTML: string | TrustedHTML }, value: string) {
    element.innerHTML = ttPolicy?.createHTML(value) ?? value;
}
