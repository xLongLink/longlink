/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!
//
// Do NOT change these exports in a way that something is removed unless
// intentional. These exports are used by web embedders and thus require
// an adoption when something changes.
//
// !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!

import '@/vs/workbench/workbench.web.main.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { URI } from '@vswork/core/common/uri.js';
import {
    createFileSystemProviderError,
    FileChangeType,
    FileSystemProviderCapabilities,
    FileSystemProviderErrorCode,
    FileType
} from '@vswork/platform/files/common/files.js';
import { LogLevel } from '@vswork/platform/log/common/log.js';
import {
    RemoteAuthorityResolverError,
    RemoteAuthorityResolverErrorCode
} from '@vswork/platform/remote/common/remoteAuthorityResolver.js';

import { Menu } from '@/vs/workbench/browser/web.api.js';
import { commands, create, env, logger, window, workspace } from '@/vs/workbench/browser/web.factory.js';
import { GroupOrientation } from '@/vs/workbench/services/editor/common/editorGroupsService.js';

export const files = {
    createError: createFileSystemProviderError,
    errors: FileSystemProviderErrorCode,
    capabilities: FileSystemProviderCapabilities.FileReadWrite | FileSystemProviderCapabilities.PathCaseSensitive,
    file: FileType.File,
    directory: FileType.Directory,
    added: FileChangeType.ADDED,
    updated: FileChangeType.UPDATED,
    deleted: FileChangeType.DELETED
};

export {
    // Factory
    create,

    // Basic Types
    URI,
    Event,
    Emitter,
    Disposable,
    GroupOrientation,
    LogLevel,
    RemoteAuthorityResolverError,
    RemoteAuthorityResolverErrorCode,

    // Facade API
    env,
    window,
    workspace,
    commands,
    logger,
    Menu
};
