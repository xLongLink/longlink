/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { NewWorkerMessage, TerminateWorkerMessage } from '../common/polyfillNestedWorker.protocol.js';

type MessageEventHandler = ((ev: MessageEvent<unknown>) => void) | null;

const _bootstrapFnSource = function _bootstrapFn(workerUrl: string) {
    const listener: EventListener = (event: Event): void => {
        // uninstall handler
        globalThis.removeEventListener('message', listener);

        // get data
        const port = <MessagePort>(<MessageEvent>event).data;

        // postMessage
        // onmessage
        Object.defineProperties(globalThis, {
            postMessage: { value: port.postMessage.bind(port) },
            onmessage: {
                get() {
                    return port.onmessage;
                },
                set(value: MessageEventHandler) {
                    port.onmessage = value;
                }
            }
            // todo onerror
        });

        port.addEventListener('message', (msg: MessageEvent<unknown>) => {
            globalThis.dispatchEvent(
                new MessageEvent('message', { data: msg.data, ports: msg.ports ? [...msg.ports] : undefined })
            );
        });

        port.start();

        // fake recursively nested worker
        Reflect.set(
            globalThis,
            'Worker',
            class {
                constructor() {
                    throw new TypeError('Nested workers from within nested worker are NOT supported.');
                }
            }
        );

        // load module
        importScripts(workerUrl);
    };

    globalThis.addEventListener('message', listener);
}.toString();

export class NestedWorker extends EventTarget implements Worker {
    onmessage: Worker['onmessage'] = null;
    onmessageerror: Worker['onmessageerror'] = null;
    onerror: Worker['onerror'] = null;

    readonly terminate: () => void;
    readonly postMessage: Worker['postMessage'];

    constructor(
        nativePostMessage: (data: NewWorkerMessage | TerminateWorkerMessage, transferables?: Transferable[]) => void,
        stringOrUrl: string | URL,
        options?: WorkerOptions
    ) {
        super();

        // create bootstrap script
        const bootstrap = `((${_bootstrapFnSource})('${stringOrUrl}'))`;
        const blob = new Blob([bootstrap], { type: 'application/javascript' });
        const blobUrl = URL.createObjectURL(blob);

        const channel = new MessageChannel();
        const id = blobUrl; // works because blob url is unique, needs ID pool otherwise

        const msg: NewWorkerMessage = { type: '_newWorker', id, port: channel.port2, url: blobUrl, options };
        nativePostMessage(msg, [channel.port2]);

        // worker-impl: functions
        this.postMessage = channel.port1.postMessage.bind(channel.port1);
        this.terminate = () => {
            const msg: TerminateWorkerMessage = { type: '_terminateWorker', id };
            nativePostMessage(msg);
            URL.revokeObjectURL(blobUrl);

            channel.port1.close();
            channel.port2.close();
        };

        // worker-impl: events
        Object.defineProperties(this, {
            onmessage: {
                get() {
                    return channel.port1.onmessage;
                },
                set(value: MessageEventHandler) {
                    channel.port1.onmessage = value;
                }
            },
            onmessageerror: {
                get() {
                    return channel.port1.onmessageerror;
                },
                set(value: MessageEventHandler) {
                    channel.port1.onmessageerror = value;
                }
            }
            // todo onerror
        });

        channel.port1.addEventListener('messageerror', (evt: MessageEvent<unknown>) => {
            const msgEvent = new MessageEvent('messageerror', { data: evt.data });
            this.dispatchEvent(msgEvent);
        });

        channel.port1.addEventListener('message', (evt: MessageEvent<unknown>) => {
            const msgEvent = new MessageEvent('message', { data: evt.data });
            this.dispatchEvent(msgEvent);
        });

        channel.port1.start();
    }
}
