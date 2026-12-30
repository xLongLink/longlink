/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { DiffScrollSyncData, MarkdownPreviewLineChanges } from '../types/previewMessaging';

export interface PreviewSettings {
    readonly source: string;
    readonly line?: number;
    readonly fragment?: string;
    readonly selectedLine?: number;
    readonly lineChanges?: MarkdownPreviewLineChanges;
    readonly diffScrollSync?: DiffScrollSyncData;

    readonly scrollPreviewWithEditor?: boolean;
    readonly scrollEditorWithPreview: boolean;
    readonly disableSecurityWarnings: boolean;
    readonly doubleClickToSwitchToEditor: boolean;
    readonly webviewResourceRoot: string;
}

export function getRawData(key: string): string {
    const element = document.getElementById('vscode-markdown-preview-data');
    if (element) {
        const data = element.getAttribute(key);
        if (data) {
            return data;
        }
    }

    throw new Error(`Could not load data for ${key}`);
}

export function getData(key: string): Record<string, unknown> {
    const value: unknown = JSON.parse(getRawData(key));
    if (!isRecord(value)) {
        throw new Error(`Invalid preview data for ${key}`);
    }
    return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === 'object' && !Array.isArray(value);
}

function isPreviewSettings(value: Record<string, unknown>): value is Record<string, unknown> & PreviewSettings {
    return (
        typeof value.source === 'string' &&
        typeof value.webviewResourceRoot === 'string' &&
        typeof value.scrollEditorWithPreview === 'boolean' &&
        typeof value.disableSecurityWarnings === 'boolean' &&
        typeof value.doubleClickToSwitchToEditor === 'boolean'
    );
}

export class SettingsManager {
    #settings: PreviewSettings;

    constructor() {
        const settings = getData('data-settings');
        if (!isPreviewSettings(settings)) {
            throw new Error('Invalid preview settings');
        }
        this.#settings = settings;
    }

    public get settings(): PreviewSettings {
        return this.#settings;
    }

    public updateSettings(newSettings: PreviewSettings) {
        this.#settings = newSettings;
    }
}
