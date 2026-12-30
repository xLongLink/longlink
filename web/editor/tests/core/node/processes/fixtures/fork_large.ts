/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as processes from '../../../../../src/vs/base/node/processes.js';

if (!process.send) { throw new Error('Expected a forked process'); }
const sender = processes.createQueuedSender({ send: process.send.bind(process) });

process.on('message', msg => {
	if (typeof msg !== 'string') { throw new TypeError('Expected a string message'); }
	sender.send(msg);
	sender.send(msg);
	sender.send(msg);
	sender.send('done');
});

sender.send('ready');