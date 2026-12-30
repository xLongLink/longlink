/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { timeout } from '@vswork/core/common/async.js';
import { toError } from '@vswork/core/common/errors.js';
import { extname } from '@vswork/core/common/path.js';
import { URI } from '@vswork/core/common/uri.js';
import { IExtensionDescription } from '@vswork/platform/extensions/common/extensions.js';

import { createApiFactoryAndRegisterActors } from '../common/extHost.api.impl.js';
import { ExtensionActivationTimesBuilder } from '../common/extHostExtensionActivator.js';
import { AbstractExtHostExtensionService } from '../common/extHostExtensionService.js';
import { RequireInterceptor } from '../common/extHostRequireInterceptor.js';
import { ExtensionRuntime } from '../common/extHostTypes.js';
import { ExtHostConsoleForwarder } from './extHostConsoleForwarder.js';

type CommonJSInitializer = (
    module: { exports: object },
    exports: object,
    require: (request: string) => unknown
) => void;

// CommonJS extensions can use sloppy mode, so an ES module wrapper would change their semantics.
interface CommonJSFunctionConstructor extends FunctionConstructor {
    new (module: 'module', exports: 'exports', require: 'require', source: string): CommonJSInitializer;
}

class WorkerRequireInterceptor extends RequireInterceptor {
    protected _installInterceptor() {}

    getModule(request: string, parent: URI): unknown {
        for (const alternativeModuleName of this._alternatives) {
            const alternative = alternativeModuleName(request);
            if (alternative) {
                request = alternative;
                break;
            }
        }

        if (this._factories.has(request)) {
            return this._factories.get(request)!.load(request, parent, () => {
                throw new Error('CANNOT LOAD MODULE from here.');
            });
        }
        return undefined;
    }
}

export class ExtHostExtensionService extends AbstractExtHostExtensionService {
    readonly extensionRuntime = ExtensionRuntime.Webworker;

    private _fakeModules?: WorkerRequireInterceptor;

    protected async _beforeAlmostReadyToRunExtensions(): Promise<void> {
        // make sure console.log calls make it to the render
        this._instaService.createInstance(ExtHostConsoleForwarder);

        // initialize API and register actors
        const apiFactory = this._instaService.invokeFunction(createApiFactoryAndRegisterActors);
        this._fakeModules = this._instaService.createInstance(WorkerRequireInterceptor, apiFactory, {
            mine: this._myRegistry,
            all: this._globalRegistry
        });
        await this._fakeModules.install();
        performance.mark('code/extHost/didInitAPI');

        await this._waitForDebuggerAttachment();
    }

    protected _getEntryPoint(extensionDescription: IExtensionDescription): string | undefined {
        return extensionDescription.browser;
    }

    protected async _loadCommonJSModule<T extends object | undefined>(
        extension: IExtensionDescription | null,
        module: URI,
        activationTimesBuilder: ExtensionActivationTimesBuilder
    ): Promise<T> {
        module = module.with({ path: ensureSuffix(module.path, '.js') });
        const extensionId = extension?.identifier.value;
        if (extensionId) {
            performance.mark(`code/extHost/willFetchExtensionCode/${extensionId}`);
        }

        // First resolve the extension entry point URI to something we can load using `fetch`
        // This needs to be done on the main thread due to a potential `resourceUriProvider` (workbench api)
        // which is only available in the main thread
        const browserUri = URI.revive(await this._mainThreadExtensionsProxy.$asBrowserUri(module));
        const response = await fetch(browserUri.toString(true));
        if (extensionId) {
            performance.mark(`code/extHost/didFetchExtensionCode/${extensionId}`);
        }

        if (response.status !== 200) {
            throw new Error(response.statusText);
        }

        // fetch JS sources as text and create a new function around it
        const source = await response.text();
        // Here we append #vscode-extension to serve as a marker, such that source maps
        // can be adjusted for the extra wrapping function.
        const sourceURL = `${module.toString(true).replace(/[\r\n\u2028\u2029]/g, encodeURIComponent)}#vscode-extension`;
        const fullSource = `${source}\n//# sourceURL=${sourceURL}`;
        let initFn: CommonJSInitializer;
        try {
            initFn = new (Function as CommonJSFunctionConstructor)('module', 'exports', 'require', fullSource);
        } catch (err: unknown) {
            const error = toError(err);
            if (extensionId) {
                console.error(`Loading code for extension ${extensionId} failed: ${error.message}`);
            } else {
                console.error(`Loading code failed: ${error.message}`);
            }
            let location = module.toString(true);
            if ('line' in error && typeof error.line === 'number') {
                location += ` line ${error.line}`;
            }
            if ('column' in error && typeof error.column === 'number') {
                location += ` column ${error.column}`;
            }
            console.error(location);
            console.error(err);
            throw err;
        }

        if (extension) {
            await this._extHostLocalizationService.initializeLocalizedMessages(extension);
        }

        // define commonjs globals: `module`, `exports`, and `require`
        const _exports = {};
        const _module = { exports: _exports };
        const _require = (request: string) => {
            const result = this._fakeModules!.getModule(request, module);
            if (result === undefined) {
                throw new Error(`Cannot load module '${request}'`);
            }
            return result;
        };

        try {
            activationTimesBuilder.codeLoadingStart();
            if (extensionId) {
                performance.mark(`code/extHost/willLoadExtensionCode/${extensionId}`);
            }
            initFn(_module, _exports, _require);
            return <T>(_module.exports !== _exports ? _module.exports : _exports);
        } finally {
            if (extensionId) {
                performance.mark(`code/extHost/didLoadExtensionCode/${extensionId}`);
            }
            activationTimesBuilder.codeLoadingStop();
        }
    }

    protected override _loadESMModule<T>(
        _extension: IExtensionDescription | null,
        _module: URI,
        _activationTimesBuilder: ExtensionActivationTimesBuilder
    ): Promise<T> {
        throw new Error('ESM modules are not supported in the web worker extension host');
    }

    async $setRemoteEnvironment(_env: { [key: string]: string | null }): Promise<void> {}

    private async _waitForDebuggerAttachment(waitTimeout = 5000) {
        // debugger attaches async, waiting for it fixes #106698 and #99222
        if (!this._initData.environment.isExtensionDevelopmentDebug) {
            return;
        }

        const deadline = Date.now() + waitTimeout;
        while (Date.now() < deadline && !Reflect.has(globalThis, '__jsDebugIsReady')) {
            await timeout(10);
        }
    }
}

function ensureSuffix(path: string, suffix: string): string {
    const extName = extname(path);
    return extName ? path : path + suffix;
}
