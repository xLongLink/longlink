/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import * as path from 'path';

import { analyzeLocalizeCalls } from '@web/scripts/editor/core/nls/nls-analysis';
import { serializeNlsData } from '@web/scripts/editor/core/nls/nlsMessages';

interface NLSEntry {
    moduleId: string;
    key: string;
    message: string;
}

export function createNLSCollector() {
    return new Map<string, NLSEntry>();
}

export async function finalizeNLS(collector: Map<string, NLSEntry>, outDir: string) {
    const indexMap = new Map<string, number>();
    if (!collector.size) return indexMap;

    const entries = [...collector].sort(
        ([, a], [, b]) => a.moduleId.localeCompare(b.moduleId) || a.key.localeCompare(b.key)
    );
    const messages = entries.map(([placeholder, entry], index) => {
        indexMap.set(placeholder, index);
        return entry.message;
    });

    await fs.promises.mkdir(outDir, { recursive: true });
    await fs.promises.writeFile(
        path.join(outDir, 'nls.messages.js'),
        `/*---------------------------------------------------------\n * Copyright (C) Microsoft Corporation. All rights reserved.\n *--------------------------------------------------------*/\nglobalThis._VSCODE_NLS_MESSAGES=${serializeNlsData(messages)};`
    );
    return indexMap;
}

export function postProcessNLS(content: string, indexMap: Map<string, number>): string {
    const localize = /["'](%%NLS:[^%]+%%)["'](\s*,\s*)(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)/g;
    const localize2 = /["'](%%NLS2:[^%]+%%)["']/g;
    return content
        .replace(localize, (match, placeholder: string, comma: string) => {
            const index = indexMap.get(placeholder);
            return index === undefined ? match : `${index}${comma}null`;
        })
        .replace(localize2, (match, placeholder: string) => {
            const index = indexMap.get(placeholder);
            return index === undefined ? match : String(index);
        });
}

export function nlsPlugin({ baseDir, collector }: { baseDir: string; collector: Map<string, NLSEntry> }) {
    // Entry points in the same bundle can request a shared module concurrently.
    const modules = new Map<string, ReturnType<typeof load>>();

    return {
        name: 'nls',
        setup(build: Bun.PluginBuilder) {
            // Transform TypeScript files to replace localize() calls with placeholders
            build.onLoad({ filter: /\.ts$/ }, (args) => {
                let result = modules.get(args.path);
                if (!result) {
                    result = load(args);
                    modules.set(args.path, result);
                }
                return result;
            });
        }
    };

    async function load(args: { path: string }): Promise<{ contents: string; loader: 'ts' } | undefined> {
        if (args.path.endsWith('.d.ts')) {
            return undefined;
        }
        const source = await fs.promises.readFile(args.path, 'utf-8');
        const calls = analyzeLocalizeCalls(source);
        if (!calls.length) {
            return undefined;
        }
        const moduleId = path.relative(baseDir, args.path).replaceAll('\\', '/').replace(/\.ts$/, '');
        const parts: string[] = [];
        let start = 0;
        for (const call of calls) {
            const prefix = call.name === 'localize2' ? 'NLS2' : 'NLS';
            const placeholder = `%%${prefix}:${moduleId}#${call.key}%%`;
            collector.set(placeholder, { moduleId, key: call.key, message: call.value });
            parts.push(source.slice(start, call.keyStart), JSON.stringify(placeholder));
            start = call.keyEnd;
        }
        parts.push(source.slice(start));
        return { contents: parts.join(''), loader: 'ts' };
    }
}
