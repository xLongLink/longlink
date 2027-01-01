/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { debounce, throttle } from '@vswork/core/common/decorators.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { OperatingSystem } from '@vswork/core/common/platform.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { IStorageService, StorageScope, StorageTarget } from '@vswork/platform/storage/common/storage.js';
import {
    IMergedEnvironmentVariableCollection,
    ISerializableEnvironmentDescriptionMap,
    ISerializableEnvironmentVariableCollection
} from '@vswork/platform/terminal/common/environmentVariable.js';
import { MergedEnvironmentVariableCollection } from '@vswork/platform/terminal/common/environmentVariableCollection.js';
import {
    deserializeEnvironmentDescriptionMap,
    deserializeEnvironmentVariableCollection,
    serializeEnvironmentDescriptionMap,
    serializeEnvironmentVariableCollection
} from '@vswork/platform/terminal/common/environmentVariableShared.js';

import { IExtensionService } from '@/vs/workbench/services/extensions/common/extensions.js';
import { IEnvironmentVariableCollectionWithPersistence, IEnvironmentVariableService } from '@/vs/workbench/contrib/terminal/common/environmentVariable.js';
import { TerminalStorageKeys } from '@/vs/workbench/contrib/terminal/common/terminalStorageKeys.js';

interface ISerializableExtensionEnvironmentVariableCollection {
    extensionIdentifier: string;
    collection: ISerializableEnvironmentVariableCollection;
    description?: ISerializableEnvironmentDescriptionMap;
    remoteAuthority?: string | null;
}

/**
 * Tracks and persists environment variable collections as defined by extensions.
 */
export class EnvironmentVariableService extends Disposable implements IEnvironmentVariableService {
    declare readonly _serviceBrand: undefined;

    collections: Map<string, IEnvironmentVariableCollectionWithPersistence> = new Map();
    mergedCollection: IMergedEnvironmentVariableCollection;
    private readonly _mergedCollectionsByAuthority = new Map<
        OperatingSystem,
        Map<string | null, IMergedEnvironmentVariableCollection>
    >();

    private readonly _onDidChangeCollections = this._register(new Emitter<IMergedEnvironmentVariableCollection>());
    get onDidChangeCollections(): Event<IMergedEnvironmentVariableCollection> {
        return this._onDidChangeCollections.event;
    }

    constructor(
        @IExtensionService private readonly _extensionService: IExtensionService,
        @IStorageService private readonly _storageService: IStorageService,
        @ILogService private readonly _logService: ILogService
    ) {
        super();

        this._storageService.remove(
            TerminalStorageKeys.DeprecatedEnvironmentVariableCollections,
            StorageScope.WORKSPACE
        );
        const collectionsJson = this._storageService.getObject<ISerializableExtensionEnvironmentVariableCollection[]>(
            TerminalStorageKeys.EnvironmentVariableCollections,
            StorageScope.WORKSPACE
        );
        if (collectionsJson) {
            collectionsJson.forEach((c) =>
                this.collections.set(c.extensionIdentifier, {
                    persistent: true,
                    map: deserializeEnvironmentVariableCollection(c.collection),
                    descriptionMap: deserializeEnvironmentDescriptionMap(c.description),
                    remoteAuthority: c.remoteAuthority
                })
            );

            // Asynchronously invalidate collections where extensions have been uninstalled, this is
            // async to avoid making all functions on the service synchronous and because extensions
            // being uninstalled is rare.
            this._invalidateExtensionCollections()?.catch(onUnexpectedError);
        }
        this.mergedCollection = this._resolveMergedCollection();

        // Listen for uninstalled/disabled extensions
        this._register(this._extensionService.onDidChangeExtensions(() => this._invalidateExtensionCollections()));
    }

    set(extensionIdentifier: string, collection: IEnvironmentVariableCollectionWithPersistence): void {
        this.collections.set(extensionIdentifier, collection);
        this._updateCollections();
    }

    delete(extensionIdentifier: string): void {
        this.collections.delete(extensionIdentifier);
        this._updateCollections();
    }

    getMergedCollection(
        remoteAuthority: string | null | undefined,
        os: OperatingSystem
    ): IMergedEnvironmentVariableCollection {
        const targetAuthority = remoteAuthority?.toLowerCase() ?? null;
        let targetCollections = this._mergedCollectionsByAuthority.get(os);
        if (!targetCollections) {
            targetCollections = new Map();
            this._mergedCollectionsByAuthority.set(os, targetCollections);
        }
        let mergedCollection = targetCollections.get(targetAuthority);
        if (!mergedCollection) {
            const collections = new Map<string, IEnvironmentVariableCollectionWithPersistence>();
            this.collections.forEach((collection, extensionIdentifier) => {
                const isKnownOrigin =
                    collection.remoteAuthority === null ||
                    (typeof collection.remoteAuthority === 'string' && collection.remoteAuthority.length > 0);
                if (!isKnownOrigin && collection.remoteAuthority !== undefined) {
                    this._logService.warn(
                        `Ignoring terminal PATH contributions with an invalid origin for extension '${extensionIdentifier}'.`
                    );
                }
                const originAuthority =
                    typeof collection.remoteAuthority === 'string'
                        ? collection.remoteAuthority.toLowerCase()
                        : collection.remoteAuthority;
                const map = new Map(collection.map);
                let filteredPath = false;
                for (const [key, mutator] of map) {
                    const isPath =
                        os === OperatingSystem.Windows
                            ? mutator.variable.toLowerCase() === 'path'
                            : mutator.variable === 'PATH';
                    if (isPath && (!isKnownOrigin || originAuthority !== targetAuthority)) {
                        map.delete(key);
                        filteredPath = true;
                    }
                }
                if (filteredPath && map.size === 0) {
                    return;
                }
                if (filteredPath && collection.descriptionMap) {
                    // PATH-specific descriptions are not truthful after filtering.
                    collections.set(extensionIdentifier, { ...collection, map, descriptionMap: undefined });
                } else {
                    collections.set(extensionIdentifier, { ...collection, map });
                }
            });
            mergedCollection = new MergedEnvironmentVariableCollection(collections);
            targetCollections.set(targetAuthority, mergedCollection);
        }
        return mergedCollection;
    }

    private _updateCollections(): void {
        this._persistCollectionsEventually();
        this._mergedCollectionsByAuthority.clear();
        this.mergedCollection = this._resolveMergedCollection();
        this._notifyCollectionUpdatesEventually();
    }

    @throttle(1000)
    private _persistCollectionsEventually(): void {
        this._persistCollections();
    }

    protected _persistCollections(): void {
        const collectionsJson: ISerializableExtensionEnvironmentVariableCollection[] = [];
        this.collections.forEach((collection, extensionIdentifier) => {
            if (collection.persistent) {
                collectionsJson.push({
                    extensionIdentifier,
                    collection: serializeEnvironmentVariableCollection(this.collections.get(extensionIdentifier)!.map),
                    description: serializeEnvironmentDescriptionMap(collection.descriptionMap),
                    remoteAuthority: collection.remoteAuthority
                });
            }
        });
        const stringifiedJson = JSON.stringify(collectionsJson);
        this._storageService.store(
            TerminalStorageKeys.EnvironmentVariableCollections,
            stringifiedJson,
            StorageScope.WORKSPACE,
            StorageTarget.MACHINE
        );
    }

    @debounce(1000)
    private _notifyCollectionUpdatesEventually(): void {
        this._notifyCollectionUpdates();
    }

    protected _notifyCollectionUpdates(): void {
        this._onDidChangeCollections.fire(this.mergedCollection);
    }

    private _resolveMergedCollection(): IMergedEnvironmentVariableCollection {
        return new MergedEnvironmentVariableCollection(this.collections);
    }

    private async _invalidateExtensionCollections(): Promise<void> {
        await this._extensionService.whenInstalledExtensionsRegistered();
        const registeredExtensions = this._extensionService.extensions;
        let changes = false;
        this.collections.forEach((_, extensionIdentifier) => {
            const isExtensionRegistered = registeredExtensions.some((r) => r.identifier.value === extensionIdentifier);
            if (!isExtensionRegistered) {
                this.collections.delete(extensionIdentifier);
                changes = true;
            }
        });
        if (changes) {
            this._updateCollections();
        }
    }
}
