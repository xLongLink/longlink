/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// *********************************************************************
// *                                                                   *
// *  We need this to redirect to node_modules from the remote-folder. *
// *  This ONLY applies when running out of source.                   *
// *                                                                   *
// *********************************************************************

import { promises } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

// SEE https://nodejs.org/docs/latest/api/module.html#initialize

const redirects = new Map<string, { url: string; format: string }>();

function isRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === 'object' && !Array.isArray(value);
}

async function readPackage(dir: string) {
    const value: unknown = JSON.parse(await promises.readFile(join(dir, 'package.json'), 'utf8'));
    if (!isRecord(value)) throw new Error(`Invalid package.json in ${dir}`);
    return value;
}

function resolveCondition(value: unknown): string | undefined {
    if (typeof value === 'string') return value;
    return isRecord(value) && typeof value.default === 'string' ? value.default : undefined;
}

/**
 * Returns the `type` of the `package.json` closest to `entryDir`, stopping at the
 * package root. Like Node.js, this honors nested `package.json` files that mark only
 * a subfolder as ESM (e.g. `@hpke/core`'s `esm/` folder).
 */
async function getNearestPackageType(entryDir: string, packageRoot: string, rootType: unknown): Promise<unknown> {
    for (let dir = entryDir; dir !== packageRoot && dir.startsWith(packageRoot); dir = dirname(dir)) {
        try {
            return (await readPackage(dir)).type;
        } catch {
            // no package.json in this folder, continue with the parent
        }
    }
    return rootType;
}

export async function initialize(injectPath: string): Promise<void> {
    // populate mappings

    const { dependencies } = await readPackage(join(injectPath, '..'));
    if (!isRecord(dependencies)) throw new Error(`Missing dependencies for ${injectPath}`);

    for (const name of Object.keys(dependencies)) {
        try {
            const packageRoot = await promises.realpath(join(injectPath, name));
            const pkgJson = await readPackage(packageRoot);

            // Determine the entry point: prefer exports["."].import for ESM, then main.
            // Handle conditional export targets where exports["."].import/default
            // can be a string or an object with a string `default` field.
            // (Added for copilot-sdk)
            let main: string | undefined;
            if (isRecord(pkgJson.exports) && pkgJson.exports['.']) {
                const dotExport = pkgJson.exports['.'];
                if (typeof dotExport === 'string') {
                    main = dotExport;
                } else if (isRecord(dotExport)) {
                    main = resolveCondition(dotExport.import) ?? resolveCondition(dotExport.default);
                }
            }
            if (typeof main !== 'string') {
                main = typeof pkgJson.main === 'string' ? pkgJson.main : undefined;
            }

            if (!main) {
                main = 'index.js';
            }
            if (!main.endsWith('.js') && !main.endsWith('.mjs') && !main.endsWith('.cjs')) {
                main += '.js';
            }
            const mainPath = join(packageRoot, main);
            // Determine module format: .mjs is always ESM, .cjs always CJS, otherwise check the nearest type field
            const isModule = main.endsWith('.mjs')
                ? true
                : main.endsWith('.cjs')
                  ? false
                  : (await getNearestPackageType(dirname(mainPath), packageRoot, pkgJson.type)) === 'module';
            redirects.set(name, { url: pathToFileURL(mainPath).href, format: isModule ? 'module' : 'commonjs' });
        } catch (err) {
            console.error(name);
            console.error(err);
        }
    }

    console.log(`[bootstrap-import] Initialized node_modules redirector for: ${injectPath}`);
}

export async function resolve(
    specifier: string | number,
    context: unknown,
    nextResolve: (arg0: unknown, arg1: unknown) => unknown
) {
    const redirect = redirects.get(String(specifier));
    if (redirect) {
        return { ...redirect, shortCircuit: true };
    }

    // Defer to the next hook in the chain, which would be the
    // Node.js default resolve if this is the last user-specified loader.
    return await nextResolve(specifier, context);
}
