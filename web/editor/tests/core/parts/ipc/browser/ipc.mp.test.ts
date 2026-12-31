/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { DisposableStore } from '../../../../../../src/vs/base/common/lifecycle.js';
import { Client as MessagePortClient } from '../../../../../../src/vs/base/parts/ipc/browser/ipc.mp.js';
import { ProxyChannel } from '../../../../../../src/vs/base/parts/ipc/common/ipc.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../common/utils.js';

suite('IPC, MessagePorts', () => {
    test('message passing', async () => {
        const store = disposables.add(new DisposableStore());
        const { port1, port2 } = new MessageChannel();

        const client1 = new MessagePortClient(port1, 'client1');
        const client2 = new MessagePortClient(port2, 'client2');

        client1.registerChannel('client1', ProxyChannel.fromService({ testMethodClient1: () => 'success1' }, store));
        client2.registerChannel('client2', ProxyChannel.fromService({ testMethodClient2: () => 'success2' }, store));
        const channelClient1 = client2.getChannel('client1');
        assert.strictEqual(await channelClient1.call('testMethodClient1'), 'success1');

        const channelClient2 = client1.getChannel('client2');
        assert.strictEqual(await channelClient2.call('testMethodClient2'), 'success2');

        client1.dispose();
        client2.dispose();
    });

    const disposables = ensureNoDisposablesAreLeakedInTestSuite();
});
