/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import fs from 'fs';
import path from 'path';

import log, { style } from '../core/log.ts';

import * as monacodts from './monaco-api.ts';

const REPO_SRC_FOLDER = path.resolve(import.meta.dirname, '../..');

export class MonacoGenerator {
    private readonly _isWatch: boolean;

    private readonly _watchedFiles: { [filePath: string]: boolean };
    private readonly _fsProvider: monacodts.FSProvider;
    private readonly _declarationResolver: monacodts.DeclarationResolver;

    constructor(isWatch: boolean) {
        this._isWatch = isWatch;
        this._watchedFiles = {};
        const onWillReadFile = (moduleId: string, filePath: string) => {
            if (!this._isWatch) {
                return;
            }
            if (this._watchedFiles[filePath]) {
                return;
            }
            this._watchedFiles[filePath] = true;

            fs.watchFile(filePath, () => {
                this._declarationResolver.invalidateCache(moduleId);
                this._executeSoon();
            });
        };
        this._fsProvider = new (class extends monacodts.FSProvider {
            public readFileSync(moduleId: string, filePath: string): Buffer {
                onWillReadFile(moduleId, filePath);
                return super.readFileSync(moduleId, filePath);
            }
        })();
        this._declarationResolver = new monacodts.DeclarationResolver(this._fsProvider);

        if (this._isWatch) {
            fs.watchFile(monacodts.RECIPE_PATH, () => {
                this._executeSoon();
            });
        }
    }

    private _executeSoonTimer: NodeJS.Timeout | null = null;
    private _executeSoon(): void {
        if (this._executeSoonTimer !== null) {
            clearTimeout(this._executeSoonTimer);
            this._executeSoonTimer = null;
        }
        this._executeSoonTimer = setTimeout(() => {
            this._executeSoonTimer = null;
            this.execute();
        }, 20);
    }

    private _run(): monacodts.IMonacoDeclarationResult | null {
        const r = monacodts.run3(this._declarationResolver);
        if (!r && !this._isWatch) {
            // The build must always be able to generate the monaco.d.ts
            throw new Error(`monaco.d.ts generation error - Cannot continue`);
        }
        return r;
    }

    private _log(message: string, ...rest: unknown[]): void {
        log(style('cyan', '[monaco.d.ts]'), message, ...rest);
    }

    public execute(): void {
        const startTime = Date.now();
        const result = this._run();
        if (!result) {
            // nothing really changed
            return;
        }
        if (result.isTheSame) {
            return;
        }

        fs.writeFileSync(result.filePath, result.content);
        fs.writeFileSync(path.join(REPO_SRC_FOLDER, 'src/vs/editor/common/standalone/standaloneEnums.ts'), result.enums);
        this._log(`monaco.d.ts is changed - total time took ${Date.now() - startTime} ms`);
        if (!this._isWatch) {
            throw new Error('monaco.d.ts is no longer up to date. Please run bun run watch and commit the new file.');
        }
    }
}
