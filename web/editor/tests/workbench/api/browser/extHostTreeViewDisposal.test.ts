/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise, DeferredPromise, timeout } from '@vswork/core/common/async.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { NullLogService } from '@vswork/platform/log/common/log.js';
import type { TreeDataProvider, TreeItem } from 'vscode';

import { MainThreadCommandsShape, MainThreadTreeViewsShape } from '../../../../../src/vs/workbench/api/common/extHost.protocol.js';
import { ExtHostCommands } from '../../../../../src/vs/workbench/api/common/extHostCommands.js';
import { IExtHostTelemetry } from '../../../../../src/vs/workbench/api/common/extHostTelemetry.js';
import { ExtHostTreeViews } from '../../../../../src/vs/workbench/api/common/extHostTreeViews.js';
import { nullExtensionDescription } from '../../../../../src/vs/workbench/services/extensions/common/extensions.js';
import { SingleProxyRPCProtocol } from '../common/testRPCProtocol.js';

suite('ExtHostTreeViews registration lifetime', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();
    let service: ExtHostTreeViews;
    let removed: string[];
    let registration: Promise<void>;

    class Provider implements TreeDataProvider<string> {
        getChildren(): string[] {
            return ['item'];
        }
        getTreeItem(label: string): TreeItem {
            return { label };
        }
    }

    setup(() => {
        removed = [];
        registration = Promise.resolve();
        const commands = new ExtHostCommands(
            SingleProxyRPCProtocol(
                new (class extends mock<MainThreadCommandsShape>() {
                    override $registerCommand(): void {}
                    override $unregisterCommand(): void {}
                })()
            ),
            new NullLogService(),
            new (class extends mock<IExtHostTelemetry>() {})()
        );
        service = disposables.add(
            new ExtHostTreeViews(
                new (class extends mock<MainThreadTreeViewsShape>() {
                    override $registerTreeViewDataProvider(): Promise<void> {
                        return registration;
                    }
                    override $disposeTree(id: string): Promise<void> {
                        return asPromise(() => {
                            removed.push(id);
                        });
                    }
                })(),
                commands,
                new NullLogService()
            )
        );
    });

    async function disposeView(): Promise<WeakRef<Provider>> {
        const provider = new Provider();
        const view = service.createTreeView('disposed', { treeDataProvider: provider }, nullExtensionDescription);
        await view.dispose();
        return new WeakRef(provider);
    }

    test('disposed view providers become collectible while the service remains alive', async function () {
        if (typeof globalThis.gc !== 'function') {
            this.skip(); // Run the Electron suite with --js-flags=--expose-gc.
        }
        const ref = await disposeView();
        await timeout(0);
        await globalThis.gc({ type: 'major', execution: 'async' });
        assert.strictEqual(ref.deref() === undefined, true, 'Disposed tree view provider is still strongly retained');
    });

    test('disposing one view preserves other live providers', async () => {
        service.createTreeView('remaining', { treeDataProvider: new Provider() }, nullExtensionDescription);
        await disposeView();
        const children = await service.$getChildren('remaining');
        const group = children?.[0];
        const item = group && 'length' in group ? group[1] : undefined;
        assert.deepStrictEqual(
            { removed, label: typeof item === 'object' ? item.label?.label : undefined },
            { removed: ['disposed'], label: 'item' }
        );
    });

    test('registered data providers can still be disposed repeatedly', async () => {
        const registration = service.registerTreeDataProvider('provider', new Provider(), nullExtensionDescription);
        await registration.dispose();
        await registration.dispose();
        assert.deepStrictEqual(removed, ['provider']);
        await assert.rejects(service.$getChildren('provider'));
    });

    test('shutdown still disposes all live registrations', async () => {
        service.createTreeView('first', { treeDataProvider: new Provider() }, nullExtensionDescription);
        service.createTreeView('second', { treeDataProvider: new Provider() }, nullExtensionDescription);
        service.dispose();
        await timeout(0);
        assert.deepStrictEqual(removed, ['first', 'second']);
    });

    test('pending old-view disposal does not remove a replacement', async () => {
        const pending = new DeferredPromise<void>();
        registration = pending.p;
        const oldView = service.createTreeView(
            'replaced',
            { treeDataProvider: new Provider() },
            nullExtensionDescription
        );
        const oldDisposal: unknown = oldView.dispose();
        service.createTreeView('replaced', { treeDataProvider: new Provider() }, nullExtensionDescription);
        await pending.complete();
        await oldDisposal;
        const children = await service.$getChildren('replaced');
        const group = children?.[0];
        const item = group && 'length' in group ? group[1] : undefined;
        assert.deepStrictEqual(
            { removed, label: typeof item === 'object' ? item.label?.label : undefined },
            { removed: [], label: 'item' }
        );
    });
});
