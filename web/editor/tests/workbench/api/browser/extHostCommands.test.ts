/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { CommandsRegistry } from '@vswork/platform/commands/common/commands.js';
import { NullLogService } from '@vswork/platform/log/common/log.js';

import { MainThreadCommandsShape } from '../../../../../src/vs/workbench/api/common/extHost.protocol.js';
import { ExtHostCommands } from '../../../../../src/vs/workbench/api/common/extHostCommands.js';
import { IExtHostTelemetry } from '../../../../../src/vs/workbench/api/common/extHostTelemetry.js';
import { SingleProxyRPCProtocol } from '../common/testRPCProtocol.js';

suite('ExtHostCommands', function () {
    ensureNoDisposablesAreLeakedInTestSuite();

    test('dispose calls unregister', function () {
        let lastUnregister: string;

        const shape = new (class extends mock<MainThreadCommandsShape>() {
            override $registerCommand(_id: string): void {
                //
            }
            override $unregisterCommand(id: string): void {
                lastUnregister = id;
            }
        })();

        const commands = new ExtHostCommands(
            SingleProxyRPCProtocol(shape),
            new NullLogService(),
            new (class extends mock<IExtHostTelemetry>() {
                override onExtensionError(): boolean {
                    return true;
                }
            })()
        );
        commands.registerCommand(true, 'foo', () => {}).dispose();
        assert.strictEqual(lastUnregister!, 'foo');
        assert.strictEqual(CommandsRegistry.getCommand('foo'), undefined);
    });

    test('dispose bubbles only once', function () {
        let unregisterCounter = 0;

        const shape = new (class extends mock<MainThreadCommandsShape>() {
            override $registerCommand(_id: string): void {
                //
            }
            override $unregisterCommand(_id: string): void {
                unregisterCounter += 1;
            }
        })();

        const commands = new ExtHostCommands(
            SingleProxyRPCProtocol(shape),
            new NullLogService(),
            new (class extends mock<IExtHostTelemetry>() {
                override onExtensionError(): boolean {
                    return true;
                }
            })()
        );
        const reg = commands.registerCommand(true, 'foo', () => {});
        reg.dispose();
        reg.dispose();
        reg.dispose();
        assert.strictEqual(unregisterCounter, 1);
    });

    test('execute with retry', async function () {
        let count = 0;

        const shape = new (class extends mock<MainThreadCommandsShape>() {
            override $registerCommand(_id: string): void {
                //
            }
            override $executeCommand<T>(id: string, args: unknown[], retry: boolean): Promise<T | undefined> {
                return asPromise(() => {
                    count++;
                    assert.strictEqual(retry, count === 1);
                    if (count === 1) {
                        assert.strictEqual(retry, true);
                        throw new Error('$executeCommand:retry');
                    } else {
                        assert.strictEqual(retry, false);
                        return 17 as T;
                    }
                });
            }
        })();

        const commands = new ExtHostCommands(
            SingleProxyRPCProtocol(shape),
            new NullLogService(),
            new (class extends mock<IExtHostTelemetry>() {
                override onExtensionError(): boolean {
                    return true;
                }
            })()
        );

        const result: number = await commands.executeCommand('fooo', [this, true]);
        assert.strictEqual(result, 17);
        assert.strictEqual(count, 2);
    });

    test('onCommand:abc activates extensions when executed from command palette, but not when executed programmatically with vscode.commands.executeCommand #150293', async function () {
        const activationEvents: string[] = [];

        const shape = new (class extends mock<MainThreadCommandsShape>() {
            override $registerCommand(_id: string): void {
                //
            }
            override $fireCommandActivationEvent(id: string): void {
                activationEvents.push(id);
            }
        })();
        const commands = new ExtHostCommands(
            SingleProxyRPCProtocol(shape),
            new NullLogService(),
            new (class extends mock<IExtHostTelemetry>() {
                override onExtensionError(): boolean {
                    return true;
                }
            })()
        );

        commands.registerCommand(true, 'extCmd', (args: unknown) => args);

        const result: unknown = await commands.executeCommand('extCmd', this);
        assert.strictEqual(result, this);
        assert.deepStrictEqual(activationEvents, ['extCmd']);
    });
});
