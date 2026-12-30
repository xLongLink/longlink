/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    AppResourcePath,
    FileAccess,
    nodeModulesAsarPath,
    nodeModulesPath,
    Schemas,
    VSCODE_AUTHORITY
} from './base/common/network.js';
import * as platform from './base/common/platform.js';
import { URI } from './base/common/uri.js';
import { generateUuid } from './base/common/uuid.js';

type Define = (id: unknown, dependencies?: unknown, callback?: unknown) => void;
const runtime: typeof globalThis & {
    define?: Define;
    trustedTypes?: TrustedTypePolicyFactory;
    _VSCODE_WEB_PACKAGE_TTP?: Pick<TrustedTypePolicy, 'name' | 'createScriptURL'>;
    vscode?: { context?: { configuration(): { product?: { commit?: string } } | undefined } };
} = globalThis;

interface DefineCall {
    readonly dependencies: readonly unknown[];
    readonly callback: unknown;
}

interface NodeModule {
    wrap(source: string): string;
    createRequire(url: string): {
        (name: 'fs'): { readFileSync(path: string, encoding: 'utf8'): string };
        (name: 'vm'): { Script: new (source: string) => { runInThisContext(): unknown } };
    };
}

function isBuiltProduct(): boolean {
    return Boolean((runtime._VSCODE_PRODUCT_JSON ?? runtime.vscode?.context?.configuration()?.product)?.commit);
}

function isFactory(value: unknown): value is (...args: unknown[]) => unknown {
    return typeof value === 'function';
}

enum AMDModuleImporterState {
    Uninitialized = 1,
    InitializedInternal,
    InitializedExternal
}

class AMDModuleImporter {
    public static INSTANCE = new AMDModuleImporter();

    private readonly _isWebWorker =
        typeof self === 'object' && self.constructor && self.constructor.name === 'DedicatedWorkerGlobalScope';
    private readonly _isRenderer = typeof document === 'object';

    private readonly _defineCalls: DefineCall[] = [];
    private _define: Define | undefined;
    private _state = AMDModuleImporterState.Uninitialized;
    private _amdPolicy: Pick<TrustedTypePolicy, 'name' | 'createScriptURL'> | undefined;

    private _initialize(): void {
        if (this._state === AMDModuleImporterState.Uninitialized) {
            if (runtime.define) {
                this._state = AMDModuleImporterState.InitializedExternal;
                return;
            }
        } else {
            return;
        }

        this._state = AMDModuleImporterState.InitializedInternal;

        const define = (id: unknown, dependencies?: unknown, callback?: unknown) => {
            if (typeof id !== 'string') {
                callback = dependencies;
                dependencies = id;
            }
            this._defineCalls.push(
                Array.isArray(dependencies) ? { dependencies, callback } : { dependencies: [], callback: dependencies }
            );
        };
        define.amd = true;
        this._define = define;

        // Scripts run asynchronously in renderers and web workers, so `define` stays global there. In node.js,
        // `_nodeJSLoadScript` runs them synchronously and makes `define` global only meanwhile: with a global AMD
        // `define`, UMD packages that are imported later register with it instead of exporting their API.
        if (this._isRenderer || this._isWebWorker) {
            runtime.define = define;
        }

        if (this._isRenderer) {
            this._amdPolicy =
                runtime._VSCODE_WEB_PACKAGE_TTP ??
                window.trustedTypes?.createPolicy('amdLoader', {
                    createScriptURL(value: string) {
                        if (value.startsWith(window.location.origin)) {
                            return value;
                        }
                        if (value.startsWith(`${Schemas.vscodeFileResource}://${VSCODE_AUTHORITY}`)) {
                            return value;
                        }
                        throw new Error(`[trusted_script_src] Invalid script url: ${value}`);
                    }
                });
        } else if (this._isWebWorker) {
            this._amdPolicy =
                runtime._VSCODE_WEB_PACKAGE_TTP ??
                runtime.trustedTypes?.createPolicy('amdLoader', {
                    createScriptURL(value: string) {
                        return value;
                    }
                });
        }
    }

    public async load(scriptSrc: string): Promise<unknown> {
        this._initialize();

        if (this._state === AMDModuleImporterState.InitializedExternal) {
            return new Promise((resolve) => {
                runtime.define!(generateUuid(), [scriptSrc], resolve);
            });
        }

        const defineCall = await (this._isWebWorker
            ? this._workerLoadScript(scriptSrc)
            : this._isRenderer
              ? this._rendererLoadScript(scriptSrc)
              : this._nodeJSLoadScript(scriptSrc));
        if (!defineCall) {
            console.warn(`Did not receive a define call from script ${scriptSrc}`);
            return undefined;
        }
        // TODO@esm require, module
        const exports = {};
        const dependencyModules = defineCall.dependencies.filter((mod) => mod !== 'exports');

        if (dependencyModules.length > 0) {
            throw new Error(
                `Cannot resolve dependencies for script ${scriptSrc}. The dependencies are: ${dependencyModules.join(', ')}`
            );
        }
        if (isFactory(defineCall.callback)) {
            return defineCall.callback(...defineCall.dependencies.map(() => exports)) ?? exports;
        } else {
            return defineCall.callback;
        }
    }

    private _rendererLoadScript(scriptSrc: string): Promise<DefineCall | undefined> {
        return new Promise<DefineCall | undefined>((resolve, reject) => {
            const scriptElement = document.createElement('script');
            scriptElement.setAttribute('async', 'async');
            scriptElement.setAttribute('type', 'text/javascript');

            const unbind = () => {
                scriptElement.removeEventListener('load', loadEventListener);
                scriptElement.removeEventListener('error', errorEventListener);
            };

            const loadEventListener = () => {
                unbind();
                resolve(this._defineCalls.pop());
            };

            const errorEventListener = (e: Event) => {
                unbind();
                reject(new Error(`Could not load AMD script ${scriptSrc}`, { cause: e }));
            };

            scriptElement.addEventListener('load', loadEventListener);
            scriptElement.addEventListener('error', errorEventListener);
            if (this._amdPolicy) {
                scriptSrc = this._amdPolicy.createScriptURL(scriptSrc) as unknown as string;
            }
            scriptElement.setAttribute('src', scriptSrc);
            window.document.getElementsByTagName('head')[0].appendChild(scriptElement);
        });
    }

    private async _workerLoadScript(scriptSrc: string): Promise<DefineCall | undefined> {
        if (this._amdPolicy) {
            scriptSrc = this._amdPolicy.createScriptURL(scriptSrc) as unknown as string;
        }
        await import(/* webpackIgnore: true */ /* @vite-ignore */ scriptSrc);
        return this._defineCalls.pop();
    }

    private async _nodeJSLoadScript(scriptSrc: string): Promise<DefineCall | undefined> {
        // `import('module')` is not remapped (only `fs` is), so it yields the real
        // `module` builtin. We use its `createRequire` to obtain `fs`/`vm`: the ESM
        // resolution hook maps `import('fs')` to the ASAR-unaware `original-fs`, but
        // `scriptSrc` may point inside the `node_modules.asar` archive. The `fs`
        // returned by `require` stays ASAR-aware in Electron, so it can read module
        // files from within the archive.
        const module = (
            (await import(/* webpackIgnore: true */ /* @vite-ignore */ `${'module'}`)) as { default: NodeModule }
        ).default;
        const nodeRequire = module.createRequire(import.meta.url);
        const fs = nodeRequire('fs');
        const vm = nodeRequire('vm');

        const filePath = URI.parse(scriptSrc).fsPath;
        const content = fs.readFileSync(filePath, 'utf8');
        const scriptSource = module.wrap(content.replace(/^#!.*/, ''));
        const script = new vm.Script(scriptSource);
        const compileWrapper: unknown = script.runInThisContext();
        if (!isFactory(compileWrapper)) throw new Error('Invalid AMD module wrapper');
        const previousDefine = runtime.define;
        runtime.define = this._define;
        try {
            compileWrapper();
        } finally {
            if (previousDefine === undefined) {
                delete runtime.define;
            } else {
                runtime.define = previousDefine;
            }
        }
        return this._defineCalls.pop();
    }
}

const cache = new Map<string, Promise<unknown>>();

/**
 * Utility for importing an AMD node module. This util supports AMD and ESM contexts and should be used while the ESM adoption
 * is on its way.
 *
 * e.g. pass in `vscode-textmate/release/main.js`
 */
export function importAMDNodeModule<T>(
    nodeModuleName: string,
    pathInsideNodeModule: string,
    isBuilt?: boolean
): Promise<T>;
export async function importAMDNodeModule(
    nodeModuleName: string,
    pathInsideNodeModule: string,
    isBuilt = isBuiltProduct()
): Promise<unknown> {
    const nodeModulePath = pathInsideNodeModule ? `${nodeModuleName}/${pathInsideNodeModule}` : nodeModuleName;
    const cached = cache.get(nodeModulePath);
    if (cached) return cached;
    const scriptSrc = /^\w[\w+.-]*:\/\//.test(nodeModulePath) ? nodeModulePath : moduleUrl(nodeModulePath, isBuilt);
    const result = AMDModuleImporter.INSTANCE.load(scriptSrc);
    cache.set(nodeModulePath, result);
    return result;
}

export function resolveAmdNodeModulePath(nodeModuleName: string, pathInsideNodeModule: string): string {
    return moduleUrl(`${nodeModuleName}/${pathInsideNodeModule}`, isBuiltProduct());
}

function moduleUrl(nodeModulePath: string, isBuilt: boolean): string {
    const useASAR = isBuilt && (platform.isElectron || (platform.isWebWorker && platform.hasElectronUserAgent));

    const actualNodeModulesPath = useASAR ? nodeModulesAsarPath : nodeModulesPath;
    const resourcePath: AppResourcePath = `${actualNodeModulesPath}/${nodeModulePath}`;
    return FileAccess.asBrowserUri(resourcePath).toString(true);
}
