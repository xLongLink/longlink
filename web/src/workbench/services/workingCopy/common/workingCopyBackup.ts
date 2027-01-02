/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { VSBufferReadable, VSBufferReadableStream } from '@/base/common/buffer.js';
import { CancellationToken } from '@/base/common/cancellation.js';
import { ETAG_DISABLED, type IBaseFileStatWithMetadata, type IFileStatWithMetadata } from '@/platform/files/common/files.js';
import { createDecorator } from '@/platform/instantiation/common/instantiation.js';

import { IWorkingCopyBackupMeta, IWorkingCopyIdentifier } from '@/workbench/services/workingCopy/common/workingCopy.js';

export const IWorkingCopyBackupService = createDecorator<IWorkingCopyBackupService>('workingCopyBackupService');

export function selectResolvedFileStat(
    current: IFileStatWithMetadata | undefined,
    incoming: IFileStatWithMetadata,
    saveBase?: IFileStatWithMetadata
): IFileStatWithMetadata {
    if (!current) return incoming;
    // A resolve can replace the save baseline while the write is in flight.
    if (saveBase && current !== saveBase && (current.revision !== undefined || incoming.revision !== undefined)) {
        return current;
    }
    if (incoming.revision !== undefined || incoming.mtime >= current.mtime) return incoming;
    return { ...current, readonly: incoming.readonly, locked: incoming.locked };
}

export interface IFileBackupMeta extends IWorkingCopyBackupMeta {
    readonly mtime: number;
    readonly ctime: number;
    readonly size: number;
    readonly etag: string;
    readonly revision?: string | null;
    readonly orphaned: boolean;
}

export function fileBackupMeta(stat: IBaseFileStatWithMetadata | undefined, orphaned: boolean): IFileBackupMeta | undefined {
    if (!stat) return undefined;
    const { mtime, ctime, size, etag, revision } = stat;
    return { mtime, ctime, size, etag, revision, orphaned };
}

export function restoreFileMetadata(meta: IFileBackupMeta | undefined) {
    return {
        mtime: meta?.mtime ?? Date.now(),
        ctime: meta?.ctime ?? Date.now(),
        size: meta?.size ?? 0,
        etag: meta?.etag ?? ETAG_DISABLED,
        // Legacy backups cannot safely adopt a revision from a subsequent read.
        revision: typeof meta?.revision === 'string' && meta.revision ? meta.revision : null
    };
}

/**
 * A resolved working copy backup carries the backup value
 * as well as associated metadata with it.
 */
export interface IResolvedWorkingCopyBackup<T extends IWorkingCopyBackupMeta> {
    /**
     * The content of the working copy backup.
     */
    readonly value: VSBufferReadableStream;

    /**
     * Additional metadata that is associated with
     * the working copy backup.
     */
    readonly meta?: T;
}

/**
 * The working copy backup service is the main service to handle backups
 * for working copies.
 * Methods allow to persist and resolve working copy backups from the file
 * system.
 */
export interface IWorkingCopyBackupService {
    readonly _serviceBrand: undefined;

    /**
     * Finds out if a working copy backup with the given identifier
     * and optional version exists.
     *
     * Note: if the backup service has not been initialized yet, this may return
     * the wrong result. Always use `resolve()` if you can do a long running
     * operation.
     */
    hasBackupSync(identifier: IWorkingCopyIdentifier, versionId?: number): boolean;

    /**
     * Gets a list of working copy backups for the current workspace.
     */
    getBackups(): Promise<readonly IWorkingCopyIdentifier[]>;

    /**
     * Resolves the working copy backup for the given identifier if that exists.
     */
    resolve<T extends IWorkingCopyBackupMeta>(
        identifier: IWorkingCopyIdentifier
    ): Promise<IResolvedWorkingCopyBackup<T> | undefined>;

    /**
     * Stores a new working copy backup for the given identifier.
     */
    backup(
        identifier: IWorkingCopyIdentifier,
        content?: VSBufferReadable | VSBufferReadableStream,
        versionId?: number,
        meta?: IWorkingCopyBackupMeta,
        token?: CancellationToken
    ): Promise<void>;

    /**
     * Discards the working copy backup associated with the identifier if it exists.
     */
    discardBackup(identifier: IWorkingCopyIdentifier, token?: CancellationToken): Promise<void>;

    /**
     * Discards all working copy backups.
     *
     * The optional set of identifiers in the filter can be
     * provided to discard all but the provided ones.
     */
    discardBackups(filter?: { except: IWorkingCopyIdentifier[] }): Promise<void>;
}
