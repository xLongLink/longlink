/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { DeferredPromise, timeout } from '@vswork/core/common/async.js';
import { CancellationToken, CancellationTokenSource } from '@vswork/core/common/cancellation.js';
import { isCancellationError } from '@vswork/core/common/errors.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { SymbolKind as LanguageSymbolKind } from '@vswork/editor/common/languages.js';
import { NullLogService } from '@vswork/platform/log/common/log.js';
import type * as vscode from 'vscode';

import { MainThreadLanguageFeaturesShape } from '../../../../../src/vs/workbench/api/common/extHost.protocol.js';
import { NullApiDeprecationService } from '../../../../../src/vs/workbench/api/common/extHostApiDeprecationService.js';
import { ExtHostCommands } from '../../../../../src/vs/workbench/api/common/extHostCommands.js';
import { ExtHostDiagnostics } from '../../../../../src/vs/workbench/api/common/extHostDiagnostics.js';
import { ExtHostDocuments } from '../../../../../src/vs/workbench/api/common/extHostDocuments.js';
import { ExtHostLanguageFeatures } from '../../../../../src/vs/workbench/api/common/extHostLanguageFeatures.js';
import { IExtHostTelemetry } from '../../../../../src/vs/workbench/api/common/extHostTelemetry.js';
import { Position, Range, SymbolKind } from '../../../../../src/vs/workbench/api/common/extHostTypes.js';
import { URITransformerService } from '../../../../../src/vs/workbench/api/common/extHostUriTransformerService.js';
import { nullExtensionDescription } from '../../../../../src/vs/workbench/services/extensions/common/extensions.js';
import { SingleProxyRPCProtocol } from '../common/testRPCProtocol.js';

suite('Extension host workspace symbol cache', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();
    const resource = URI.parse('test://symbols/example.ts');
    let extHost: ExtHostLanguageFeatures;
    let handle: number;

    setup(() => {
        const proxy = new (class extends mock<MainThreadLanguageFeaturesShape>() {
            override $registerNavigateTypeSupport(value: number): void {
                handle = value;
            }
            override $unregister(): void {}
        })();
        extHost = store.add(
            new ExtHostLanguageFeatures(
                SingleProxyRPCProtocol(proxy),
                new URITransformerService(null),
                new (class extends mock<ExtHostDocuments>() {})(),
                new (class extends mock<ExtHostCommands>() {})(),
                new (class extends mock<ExtHostDiagnostics>() {})(),
                new NullLogService(),
                NullApiDeprecationService,
                new (class extends mock<IExtHostTelemetry>() {
                    override onExtensionError(): boolean {
                        return true;
                    }
                })()
            )
        );
    });

    test('does not resolve workspace symbols returned after cancellation', async () => {
        const pending = new DeferredPromise<vscode.SymbolInformation[]>();
        const resolved: vscode.SymbolInformation[] = [];
        store.add(
            extHost.registerWorkspaceSymbolProvider(nullExtensionDescription, {
                provideWorkspaceSymbols: () => pending.p,
                resolveWorkspaceSymbol: (symbol) => {
                    resolved.push(symbol);
                    return symbol;
                }
            })
        );
        const cancellation = store.add(new CancellationTokenSource());
        const request = extHost.$provideWorkspaceSymbols(handle, 'late', cancellation.token);
        cancellation.cancel();
        await assert.rejects(request, isCancellationError);
        await pending.complete([
            {
                name: 'late',
                kind: SymbolKind.Function,
                containerName: '',
                location: { uri: resource, range: new Range(new Position(0, 0), new Position(0, 0)) }
            }
        ]);
        await timeout(0);

        // Each provider owns a fresh Cache whose IDs start at 1. Cancellation returns no DTO,
        // so probe the entry that would exist if the late result had been cached.
        await extHost.$resolveWorkspaceSymbol(
            handle,
            {
                name: 'late',
                kind: LanguageSymbolKind.Function,
                location: {
                    uri: resource,
                    range: { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 }
                },
                cacheId: [1, 0]
            },
            CancellationToken.None
        );
        assert.deepStrictEqual(resolved, []);
    });

    test('resolves active workspace symbols until release', async () => {
        const symbol: vscode.SymbolInformation = {
            name: 'active',
            kind: SymbolKind.Function,
            containerName: '',
            location: { uri: resource, range: new Range(new Position(0, 0), new Position(0, 0)) }
        };
        const resolved: vscode.SymbolInformation[] = [];
        store.add(
            extHost.registerWorkspaceSymbolProvider(nullExtensionDescription, {
                provideWorkspaceSymbols: () => [symbol],
                resolveWorkspaceSymbol: (symbol) => {
                    resolved.push(symbol);
                    return symbol;
                }
            })
        );
        const result = await extHost.$provideWorkspaceSymbols(handle, 'active', CancellationToken.None);
        assert.ok(result.cacheId !== undefined);
        const [item] = result.symbols;
        await extHost.$resolveWorkspaceSymbol(handle, item, CancellationToken.None);
        extHost.$releaseWorkspaceSymbols(handle, result.cacheId);
        await extHost.$resolveWorkspaceSymbol(handle, item, CancellationToken.None);
        assert.deepStrictEqual(resolved, [symbol]);
    });
});
