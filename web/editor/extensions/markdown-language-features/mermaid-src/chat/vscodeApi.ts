/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

interface PersistedState {
    mermaidSource?: string;
    panZoom?: { readonly scale: number; readonly translateX: number; readonly translateY: number };
}
export interface VsCodeApi {
    getState(): PersistedState | undefined;
    setState(state: PersistedState): void;
    postMessage(message: unknown): void;
}
