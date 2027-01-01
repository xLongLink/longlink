/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { VSBuffer } from '@vswork/core/common/buffer.js';
import { NotSupportedError } from '@vswork/core/common/errors.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { Disposable, IDisposable } from '@vswork/core/common/lifecycle.js';
import { Schemas } from '@vswork/core/common/network.js';
import { isEqual } from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import {
    createFileSystemProviderError,
    FileChangeType,
    FilePermission,
    FileSystemProviderCapabilities,
    FileSystemProviderErrorCode,
    FileType,
    IFileChange,
    IFileDeleteOptions,
    IFileOverwriteOptions,
    IFileSystemProviderWithFileReadWriteCapability,
    IStat,
    IWatchOptions
} from '@vswork/platform/files/common/files.js';
import * as JSONContributionRegistry from '@vswork/platform/jsonschemas/common/jsonContributionRegistry.js';
import { ILogService, LogLevel } from '@vswork/platform/log/common/log.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';

import { IPreferencesService } from '@/vs/workbench/services/preferences/common/preferences.js';

const schemaRegistry = Registry.as<JSONContributionRegistry.IJSONContributionRegistry>(
    JSONContributionRegistry.Extensions.JSONContribution
);

export class SettingsFileSystemProvider extends Disposable implements IFileSystemProviderWithFileReadWriteCapability {
    static readonly SCHEMA = Schemas.vscode;

    protected readonly _onDidChangeFile = this._register(new Emitter<readonly IFileChange[]>());
    readonly onDidChangeFile = this._onDidChangeFile.event;

    private static SCHEMA_ASSOCIATIONS = URI.parse(
        `${Schemas.vscode}://schemas-associations/schemas-associations.json`
    );

    constructor(
        @IPreferencesService
        private readonly preferencesService: IPreferencesService,
        @ILogService private readonly logService: ILogService
    ) {
        super();
        this._register(
            schemaRegistry.onDidChangeSchema((schemaUri) => {
                this._onDidChangeFile.fire([{ resource: URI.parse(schemaUri), type: FileChangeType.UPDATED }]);
            })
        );
        this._register(
            schemaRegistry.onDidChangeSchemaAssociations(() => {
                this._onDidChangeFile.fire([
                    { resource: SettingsFileSystemProvider.SCHEMA_ASSOCIATIONS, type: FileChangeType.UPDATED }
                ]);
            })
        );
        this._register(
            preferencesService.onDidDefaultSettingsContentChanged((uri) => {
                this._onDidChangeFile.fire([{ resource: uri, type: FileChangeType.UPDATED }]);
            })
        );
    }

    readonly capabilities: FileSystemProviderCapabilities =
        FileSystemProviderCapabilities.Readonly + FileSystemProviderCapabilities.FileReadWrite;

    readFile(uri: URI): Promise<Uint8Array> {
        if (uri.scheme !== SettingsFileSystemProvider.SCHEMA) {
            return Promise.reject(new NotSupportedError());
        }
        let content: string | undefined;
        if (uri.authority === 'schemas') {
            content = this.getSchemaContent(uri);
        } else if (uri.authority === SettingsFileSystemProvider.SCHEMA_ASSOCIATIONS.authority) {
            const schemas = Object.entries(schemaRegistry.getSchemaAssociations()).map(([url, fileMatch]) => ({
                url,
                fileMatch
            }));
            content = JSON.stringify({ schemas });
        } else if (uri.authority === 'defaultsettings') {
            content = this.preferencesService.getDefaultSettingsContent(uri);
        }
        if (content) {
            return Promise.resolve(VSBuffer.fromString(content).buffer);
        }
        return Promise.reject(createFileSystemProviderError(uri.toString(), FileSystemProviderErrorCode.FileNotFound));
    }

    stat(uri: URI): Promise<IStat> {
        if (schemaRegistry.hasSchemaContent(uri.toString()) || this.preferencesService.hasDefaultSettingsContent(uri)) {
            const currentTime = Date.now();
            return Promise.resolve({
                type: FileType.File,
                permissions: FilePermission.Readonly,
                mtime: currentTime,
                ctime: currentTime,
                size: 0
            });
        }
        if (isEqual(uri, SettingsFileSystemProvider.SCHEMA_ASSOCIATIONS)) {
            const currentTime = Date.now();
            return Promise.resolve({
                type: FileType.File,
                permissions: FilePermission.Readonly,
                mtime: currentTime,
                ctime: currentTime,
                size: 0
            });
        }
        return Promise.reject(createFileSystemProviderError(uri.toString(), FileSystemProviderErrorCode.FileNotFound));
    }

    readonly onDidChangeCapabilities = Event.None;

    watch(_resource: URI, _opts: IWatchOptions): IDisposable {
        return Disposable.None;
    }

    async mkdir(_resource: URI): Promise<void> {}
    readdir(_resource: URI): Promise<[string, FileType][]> {
        return Promise.resolve([]);
    }

    async rename(_from: URI, _to: URI, _opts: IFileOverwriteOptions): Promise<void> {}
    async delete(_resource: URI, _opts: IFileDeleteOptions): Promise<void> {}

    writeFile() {
        return Promise.reject(new NotSupportedError());
    }

    private getSchemaContent(uri: URI): string {
        const startTime = Date.now();
        const content =
            schemaRegistry.getSchemaContent(uri.toString()) ?? '{}'; /* Use empty schema if not yet registered */
        const logLevel = this.logService.getLevel();
        if (logLevel === LogLevel.Debug || logLevel === LogLevel.Trace) {
            const endTime = Date.now();
            const uncompressed = JSON.stringify(schemaRegistry.getSchemaContributions().schemas[uri.toString()]);
            this.logService.debug(
                `${uri.toString()}: ${uncompressed.length} -> ${content.length} (${Math.round(((uncompressed.length - content.length) / uncompressed.length) * 100)}%) Took ${endTime - startTime}ms`
            );
        }
        return content;
    }
}
