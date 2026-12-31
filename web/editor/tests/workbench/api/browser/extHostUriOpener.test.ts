/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { OpenerService } from '@vswork/editor/browser/services/openerService.js';
import { ExternalUriOpenerPriority } from '@vswork/editor/common/languages.js';
import { TestCodeEditorService } from '@vswork/editor/tests/browser/editorTestServices.js';
import { ExtensionIdentifier } from '@vswork/platform/extensions/common/extensions.js';
import { NullLogService } from '@vswork/platform/log/common/log.js';
import { OpenOptions } from '@vswork/platform/opener/common/opener.js';
import { IQuickInputService } from '@vswork/platform/quickinput/common/quickInput.js';
import { NullCommandService } from '@vswork/platform/tests/commands/common/nullCommandService.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { TestNotificationService } from '@vswork/platform/tests/notification/common/testNotificationService.js';
import { TestThemeService } from '@vswork/platform/tests/theme/common/testThemeService.js';
import type * as vscode from 'vscode';

import { MainThreadUriOpeners } from '../../../../../src/vs/workbench/api/browser/mainThreadUriOpeners.js';
import { ExtHostContext, MainContext } from '../../../../../src/vs/workbench/api/common/extHost.protocol.js';
import { ViewColumn } from '../../../../../src/vs/workbench/api/common/extHostTypes.js';
import { ExtHostUriOpeners } from '../../../../../src/vs/workbench/api/common/extHostUriOpener.js';
import { ExternalUriOpenerService } from '../../../../../src/vs/workbench/contrib/externalUriOpener/common/externalUriOpenerService.js';
import { IHostService } from '../../../../../src/vs/workbench/services/host/browser/host.js';
import { IPreferencesService } from '../../../../../src/vs/workbench/services/preferences/common/preferences.js';
import { TestExtensionService, TestStorageService } from '../../common/workbenchTestServices.js';
import { TestRPCProtocol } from '../common/testRPCProtocol.js';

suite('ExtHostUriOpeners', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();
    const sourceUri = URI.parse('https://source.example.com');
    const resolvedUri = URI.parse('https://resolved.example.com');
    let openerService: OpenerService;
    let opened: { uri: vscode.Uri; context: vscode.OpenExternalUriContext }[];

    setup(async () => {
        opened = [];
        const rpc = store.add(new TestRPCProtocol());
        openerService = store.add(
            new OpenerService(store.add(new TestCodeEditorService(new TestThemeService())), NullCommandService)
        );
        const externalUriOpenerService = store.add(
            new ExternalUriOpenerService(
                openerService,
                new TestConfigurationService(),
                new NullLogService(),
                new (class extends mock<IPreferencesService>() {})(),
                new (class extends mock<IQuickInputService>() {})()
            )
        );
        const extHostUriOpeners = rpc.set(ExtHostContext.ExtHostUriOpeners, new ExtHostUriOpeners(rpc));
        rpc.set(
            MainContext.MainThreadUriOpeners,
            store.add(
                new MainThreadUriOpeners(
                    rpc,
                    store.add(new TestStorageService()),
                    externalUriOpenerService,
                    new TestExtensionService(),
                    openerService,
                    new TestNotificationService(),
                    new (class extends mock<IHostService>() {
                        override async focus() {}
                    })()
                )
            )
        );
        store.add(
            openerService.registerExternalUriResolver({
                resolveExternalUri() {
                    return asPromise(() => {
                        return { resolved: resolvedUri, dispose() {} };
                    });
                }
            })
        );
        store.add(
            extHostUriOpeners.registerExternalUriOpener(
                new ExtensionIdentifier('test.opener'),
                'test-opener',
                {
                    canOpenExternalUri: () => ExternalUriOpenerPriority.Preferred,
                    openExternalUri: (uri, context) => {
                        opened.push({ uri, context });
                    }
                },
                { schemes: ['https'], label: 'Test Opener' }
            )
        );
        await rpc.sync();
    });

    for (const openToSide of [true, false, undefined]) {
        test(`maps internal openToSide=${openToSide} to viewColumn`, async () => {
            await openerService.open(sourceUri, { allowContributedOpeners: true, openToSide });

            assert.deepStrictEqual(opened, [
                { uri: resolvedUri, context: { sourceUri, viewColumn: openToSide ? ViewColumn.Beside : undefined } }
            ]);
        });
    }

    test('opens targetUri returned by canOpenExternalUri without calling openExternalUri', async () => {
        const rpc = store.add(new TestRPCProtocol());
        const targetUriOpenerService = store.add(
            new OpenerService(store.add(new TestCodeEditorService(new TestThemeService())), NullCommandService)
        );
        const externalUriOpenerService = store.add(
            new ExternalUriOpenerService(
                targetUriOpenerService,
                new TestConfigurationService(),
                new NullLogService(),
                new (class extends mock<IPreferencesService>() {})(),
                new (class extends mock<IQuickInputService>() {})()
            )
        );
        const extHostUriOpeners = rpc.set(ExtHostContext.ExtHostUriOpeners, new ExtHostUriOpeners(rpc));
        rpc.set(
            MainContext.MainThreadUriOpeners,
            store.add(
                new MainThreadUriOpeners(
                    rpc,
                    store.add(new TestStorageService()),
                    externalUriOpenerService,
                    new TestExtensionService(),
                    targetUriOpenerService,
                    new TestNotificationService(),
                    new (class extends mock<IHostService>() {
                        override async focus() {}
                    })()
                )
            )
        );
        const handledTargets: { resource: string; openToSide: boolean | undefined }[] = [];
        store.add(
            targetUriOpenerService.registerOpener({
                open: (resource, options) =>
                    asPromise(() => {
                        const uri = typeof resource === 'string' ? URI.parse(resource) : resource;
                        if (uri.scheme === 'demo-pr') {
                            const openOptions: OpenOptions | undefined = options;
                            handledTargets.push({ resource: uri.toString(), openToSide: openOptions?.openToSide });
                            return true;
                        }
                        return false;
                    })
            })
        );
        store.add(
            extHostUriOpeners.registerExternalUriOpener(
                new ExtensionIdentifier('test.targetUri'),
                'test-target-uri',
                {
                    canOpenExternalUri: (uri) => ({
                        priority: ExternalUriOpenerPriority.Preferred,
                        targetUri: URI.parse(`demo-pr://microsoft/vscode${uri.path}`)
                    })
                },
                { schemes: ['https'], label: 'Target URI Opener' }
            )
        );
        await rpc.sync();

        const prUri = URI.parse('https://github.com/microsoft/vscode/pull/123');
        await targetUriOpenerService.open(prUri, { allowContributedOpeners: true, openToSide: true });

        assert.deepStrictEqual(handledTargets, [
            { resource: 'demo-pr://microsoft/vscode/microsoft/vscode/pull/123', openToSide: true }
        ]);
    });
});
