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

import '@/workbench/workbench.web.main.js';
import { Emitter, Event } from '@/base/common/event.js';
import { Disposable } from '@/base/common/lifecycle.js';
import { URI } from '@/base/common/uri.js';
import { LogLevel } from '@/platform/log/common/log.js';
import {
    RemoteAuthorityResolverError,
    RemoteAuthorityResolverErrorCode
} from '@/platform/remote/common/remoteAuthorityResolver.js';

import { Menu } from '@/workbench/browser/web.api.js';
import { commands, create, env, logger, window } from '@/workbench/browser/web.factory.js';
import { GroupOrientation } from '@/workbench/services/editor/common/editorGroupsService.js';

export { open } from '@/workbench/browser/workspace.js';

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
    commands,
    logger,
    Menu
};
