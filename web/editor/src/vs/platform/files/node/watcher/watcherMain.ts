/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { ProxyChannel } from '@vswork/core/parts/ipc/common/ipc.js';
import { Server as ChildProcessServer } from '@vswork/core/parts/ipc/node/ipc.cp.js';
import { Server as UtilityProcessServer } from '@vswork/core/parts/ipc/node/ipc.mp.js';
import { isUtilityProcess } from '@vswork/core/parts/sandbox/node/electronTypes.js';

import { UniversalWatcher } from './watcher.js';

let server: ChildProcessServer<string> | UtilityProcessServer;
if (isUtilityProcess(process)) {
    server = new UtilityProcessServer();
} else {
    server = new ChildProcessServer('watcher');
}

const service = new UniversalWatcher();
server.registerChannel('watcher', ProxyChannel.fromService(service, new DisposableStore()));
