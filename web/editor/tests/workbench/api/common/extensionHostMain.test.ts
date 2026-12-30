/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { errorHandler, onUnexpectedError, SerializedError } from '@vswork/core/common/errors.js';
import { isFirefox, isSafari } from '@vswork/core/common/platform.js';
import { TernarySearchTree } from '@vswork/core/common/ternarySearchTree.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { ExtensionIdentifier, IExtensionDescription } from '@vswork/platform/extensions/common/extensions.js';
import { InstantiationService } from '@vswork/platform/instantiation/common/instantiationService.js';
import { ServiceCollection } from '@vswork/platform/instantiation/common/serviceCollection.js';
import { ILogService, NullLogService } from '@vswork/platform/log/common/log.js';

import { ErrorHandler } from '../../../../src/vs/workbench/api/common/extensionHostMain.js';
import { MainThreadErrorsShape, MainThreadExtensionServiceShape } from '../../../../src/vs/workbench/api/common/extHost.protocol.js';
import {
    IExtHostApiDeprecationService,
    NullApiDeprecationService
} from '../../../../src/vs/workbench/api/common/extHostApiDeprecationService.js';
import { ExtensionPaths, IExtHostExtensionService } from '../../../../src/vs/workbench/api/common/extHostExtensionService.js';
import { IExtHostRpcService } from '../../../../src/vs/workbench/api/common/extHostRpcService.js';
import { IExtHostTelemetry } from '../../../../src/vs/workbench/api/common/extHostTelemetry.js';
import {
    ExtensionDescriptionRegistry,
    IActivationEventsReader
} from '../../../../src/vs/workbench/services/extensions/common/extensionDescriptionRegistry.js';
import { nullExtensionDescription } from '../../../../src/vs/workbench/services/extensions/common/extensions.js';
import { Proxied, ProxyIdentifier } from '../../../../src/vs/workbench/services/extensions/common/proxyIdentifier.js';

suite(
    'ExtensionHostMain#ErrorHandler - Wrapping prepareStackTrace can cause slowdown and eventual stack overflow #184926 ',
    function () {
        if (isFirefox || isSafari) {
            return;
        }

        const extensionsIndex = TernarySearchTree.forUris<IExtensionDescription>();
        const mainThreadExtensionsService = new (class
            extends mock<MainThreadExtensionServiceShape>()
            implements MainThreadErrorsShape
        {
            override $onExtensionRuntimeError(_extensionId: ExtensionIdentifier, _data: SerializedError): void {}
            $onUnexpectedError(_err: unknown): void {}
        })();

        const basicActivationEventsReader: IActivationEventsReader = {
            readActivationEvents: (_extensionDescription: IExtensionDescription): string[] => {
                return [];
            }
        };

        const collection = new ServiceCollection(
            [ILogService, new NullLogService()],
            [
                IExtHostTelemetry,
                new (class extends mock<IExtHostTelemetry>() {
                    declare readonly _serviceBrand: undefined;
                    override onExtensionError(_extension: ExtensionIdentifier, _error: Error): boolean {
                        return true;
                    }
                })()
            ],
            [
                IExtHostExtensionService,
                new (class extends mock<
                    Pick<IExtHostExtensionService, 'getExtensionPathIndex' | 'getExtensionRegistry'>
                >() {
                    declare readonly _serviceBrand: undefined;
                    override getExtensionPathIndex = () => {
                        return Promise.resolve(
                            new (class extends ExtensionPaths {
                                override findSubstr(_key: URI): IExtensionDescription | undefined {
                                    findSubstrCount++;
                                    return nullExtensionDescription;
                                }
                            })(extensionsIndex)
                        );
                    };
                    override getExtensionRegistry = () => {
                        return Promise.resolve(
                            new (class extends ExtensionDescriptionRegistry {
                                override getExtensionDescription(
                                    _extensionId: ExtensionIdentifier | string
                                ): IExtensionDescription | undefined {
                                    return nullExtensionDescription;
                                }
                            })(basicActivationEventsReader, [])
                        );
                    };
                })()
            ],
            [
                IExtHostRpcService,
                new (class extends mock<IExtHostRpcService>() {
                    declare readonly _serviceBrand: undefined;
                    override getProxy<T>(_identifier: ProxyIdentifier<T>): Proxied<T> {
                        return mainThreadExtensionsService as Proxied<T>;
                    }
                })()
            ],
            [IExtHostApiDeprecationService, NullApiDeprecationService]
        );

        function readFormatter() {
            const errorConstructor: { prepareStackTrace: typeof Error.prepareStackTrace } = Error;
            return errorConstructor.prepareStackTrace;
        }
        const originalPrepareStackTrace = readFormatter();
        const insta = new InstantiationService(collection, false);

        let existingErrorHandler: (e: unknown) => void;
        let findSubstrCount = 0;

        ensureNoDisposablesAreLeakedInTestSuite();

        suiteSetup(async function () {
            existingErrorHandler = errorHandler.getUnexpectedErrorHandler();
            await insta.invokeFunction(ErrorHandler.installFullHandler);
        });

        suiteTeardown(function () {
            errorHandler.setUnexpectedErrorHandler(existingErrorHandler);
        });

        setup(function () {
            findSubstrCount = 0;
        });

        teardown(() => {
            Error.prepareStackTrace = originalPrepareStackTrace;
        });

        test('basics', function () {
            const err = new Error('test1');

            onUnexpectedError(err);

            assert.strictEqual(findSubstrCount, 1);
        });

        test('set/reset prepareStackTrace-callback', function () {
            const original = readFormatter();
            Error.prepareStackTrace = (_error, _stack) => 'stack';
            const probeErr = new Error();
            const stack = probeErr.stack;
            assert.ok(stack);
            Error.prepareStackTrace = original;
            assert.strictEqual(findSubstrCount, 1);

            // already checked
            onUnexpectedError(probeErr);
            assert.strictEqual(findSubstrCount, 1);

            // one more error
            const err = new Error('test2');
            onUnexpectedError(err);

            assert.strictEqual(findSubstrCount, 2);
        });

        test('wrap prepareStackTrace-callback', function () {
            function do_something_else(params: unknown) {
                return params;
            }

            const original = readFormatter();
            Error.prepareStackTrace = (...args) => {
                return do_something_else(original?.(...args));
            };
            const probeErr = new Error();
            const stack = probeErr.stack;
            assert.ok(stack);

            onUnexpectedError(probeErr);
            assert.strictEqual(findSubstrCount, 1);
        });

        function reassignStackTraceFormatter(times: number) {
            for (let i = 0; i < times; ++i) {
                const formatter = readFormatter();
                Error.prepareStackTrace = formatter;
            }
        }

        test('prevent rewrapping', function () {
            let do_something_count = 0;
            function do_something(_params: unknown) {
                do_something_count++;
            }

            Error.prepareStackTrace = (result, stack) => {
                do_something(stack);
                return 'fakestack';
            };

            reassignStackTraceFormatter(2_500);

            const probeErr = new Error();
            const stack = probeErr.stack;
            assert.strictEqual(stack, 'fakestack');

            onUnexpectedError(probeErr);
            assert.strictEqual(findSubstrCount, 1);

            const probeErr2 = new Error();
            onUnexpectedError(probeErr2);
            assert.strictEqual(findSubstrCount, 2);
            assert.strictEqual(do_something_count, 2);
        });

        suite('https://gist.github.com/thecrypticace/f0f2e182082072efdaf0f8e1537d2cce', function () {
            test('Restored, separate operations', () => {
                // Actual Test
                let original;

                // Operation 1
                original = readFormatter();
                reassignStackTraceFormatter(12_500);
                const err1 = new Error();
                assert.ok(err1.stack);
                assert.strictEqual(findSubstrCount, 1);
                Error.prepareStackTrace = original;

                // Operation 2
                original = readFormatter();
                reassignStackTraceFormatter(12_500);
                assert.ok(new Error().stack);
                assert.strictEqual(findSubstrCount, 2);
                Error.prepareStackTrace = original;

                // Operation 3
                original = readFormatter();
                reassignStackTraceFormatter(12_500);
                assert.ok(new Error().stack);
                assert.strictEqual(findSubstrCount, 3);
                Error.prepareStackTrace = original;

                // Operation 4
                original = readFormatter();
                reassignStackTraceFormatter(12_500);
                assert.ok(new Error().stack);
                assert.strictEqual(findSubstrCount, 4);
                Error.prepareStackTrace = original;

                // Back to Operation 1
                assert.ok(err1.stack);
                assert.strictEqual(findSubstrCount, 4);
            });

            test('Never restored, separate operations', () => {
                // Operation 1
                reassignStackTraceFormatter(12_500);
                assert.ok(new Error().stack);

                // Operation 2
                reassignStackTraceFormatter(12_500);
                assert.ok(new Error().stack);

                // Operation 3
                reassignStackTraceFormatter(12_500);
                assert.ok(new Error().stack);

                // Operation 4
                reassignStackTraceFormatter(12_500);
                assert.ok(new Error().stack);
            });

            test('Restored, too many uses before restoration', () => {
                const original = readFormatter();
                Error.prepareStackTrace = (_, stack) => stack;

                // Operation 1 — more uses of `prepareStackTrace`
                reassignStackTraceFormatter(10_000);
                assert.ok(new Error().stack);

                Error.prepareStackTrace = original;
            });
        });
    }
);
