/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import path from 'path';

import sm from 'source-map';
import * as ts from 'typescript6';

import { BuildFile as File } from '../buildFiles.ts';
import { through } from '../streams.ts';
import { analyzeLocalizeCalls, type ISpan, TextModel } from './nls-analysis.ts';
import { serializeNlsData } from './nlsMessages.ts';

type FileWithSourcemap = File & { sourceMap: sm.RawSourceMap };

/**
 * Returns a stream containing the patched JavaScript and source maps.
 */
export function nls(options: { preserveEnglish: boolean }): NodeJS.ReadWriteStream {
    let base: string;
    const files: FileWithSourcemap[] = [];
    return through<FileWithSourcemap>(
        (file) => files.push(file),
        function (done) {
            // Message indices depend on processing files in a stable order.
            for (const f of files.sort((a, b) => a.path.localeCompare(b.path))) {
                if (!f.sourceMap) {
                    return done(new Error(`File ${f.relative} does not have sourcemaps.`));
                }

                const source = f.sourceMap.sources[0];
                if (!source) {
                    return done(new Error(`File ${f.relative} does not have a source in the source map.`));
                }

                const typescript = f.sourceMap.sourcesContent![0];
                if (!typescript) {
                    return done(new Error(`File ${f.relative} does not have the original content in the source map.`));
                }

                base = f.base;
                this.push(_nls.patchFile(f, typescript, options));
            }
            const emit = (name: string, text: string) =>
                this.push(new File({ base, path: `${base}/${name}`, contents: Buffer.from(text) }));
            emit(
                'nls.metadata.json',
                JSON.stringify({ keys: _nls.moduleToNLSKeys, messages: _nls.moduleToNLSMessages }, null, '\t')
            );
            emit('nls.messages.json', JSON.stringify(_nls.allNLSMessages));
            emit('nls.keys.json', JSON.stringify(_nls.allNLSModulesAndKeys));
            emit(
                'nls.messages.js',
                `/*---------------------------------------------------------
 * Copyright (C) Microsoft Corporation. All rights reserved.
 *--------------------------------------------------------*/
globalThis._VSCODE_NLS_MESSAGES=${serializeNlsData(_nls.allNLSMessages)};`
            );
            done();
        }
    );
}

const _nls = (() => {
    const moduleToNLSKeys: { [name: string /* module ID */]: ILocalizeKey[] /* keys */ } = {};
    const moduleToNLSMessages: { [name: string /* module ID */]: string[] /* messages */ } = {};
    const allNLSMessages: string[] = [];
    const allNLSModulesAndKeys: Array<[string /* module ID */, string[] /* keys */]> = [];
    let allNLSMessagesIndex = 0;

    type ILocalizeKey = string | { key: string }; // key might contain metadata for translators and then is not just a string

    interface INlsPatchResult {
        javascript: string;
        sourcemap: sm.RawSourceMap;
        nlsMessages?: string[];
        nlsKeys?: ILocalizeKey[];
    }

    interface IPatch {
        span: ISpan;
        content: string;
    }

    function fileFrom(file: File, contents: string, path: string = file.path) {
        return new File({ contents: Buffer.from(contents), base: file.base, cwd: file.cwd, path: path });
    }

    function mappedPositionFrom(source: string, lc: ts.LineAndCharacter): sm.MappedPosition {
        return { source, line: lc.line + 1, column: lc.character };
    }

    function lcFrom(position: sm.Position): ts.LineAndCharacter {
        return { line: position.line - 1, character: position.column };
    }

    function patchJavascript(patches: IPatch[], contents: string): string {
        const model = new TextModel(contents);

        for (const patch of patches) {
            model.apply(patch.span, patch.content);
        }

        return model.toString();
    }

    function patchSourcemap(patches: IPatch[], rsm: sm.RawSourceMap, smc: sm.SourceMapConsumer): sm.RawSourceMap {
        const smg = new sm.SourceMapGenerator({ file: rsm.file, sourceRoot: rsm.sourceRoot });

        let currentLine = -1;
        let currentLineDiff = 0;
        let source: string | null = null;

        smc.eachMapping(
            (m) => {
                const patch = patches[patches.length - 1];
                const original = { line: m.originalLine, column: m.originalColumn };
                const generated = { line: m.generatedLine, column: m.generatedColumn };

                if (currentLine !== generated.line) {
                    currentLineDiff = 0;
                }

                currentLine = generated.line;
                generated.column += currentLineDiff;

                if (
                    patch &&
                    m.generatedLine - 1 === patch.span.end.line &&
                    m.generatedColumn === patch.span.end.character
                ) {
                    const originalLength = patch.span.end.character - patch.span.start.character;
                    const modifiedLength = patch.content.length;
                    const lengthDiff = modifiedLength - originalLength;
                    currentLineDiff += lengthDiff;
                    generated.column += lengthDiff;

                    patches.pop();
                }

                source = rsm.sourceRoot ? path.relative(rsm.sourceRoot, m.source) : m.source;
                source = source.replace(/\\/g, '/');
                smg.addMapping({ source, name: m.name, original, generated });
            },
            null,
            sm.SourceMapConsumer.GENERATED_ORDER
        );

        if (source) {
            smg.setSourceContent(source, smc.sourceContentFor(source));
        }

        return JSON.parse(smg.toString()) as sm.RawSourceMap;
    }

    function patch(
        typescript: string,
        javascript: string,
        sourcemap: sm.RawSourceMap,
        options: { preserveEnglish: boolean }
    ): INlsPatchResult {
        const { localize: localizeCalls, localize2: localize2Calls } = analyzeLocalizeCalls(typescript);

        if (localizeCalls.length === 0 && localize2Calls.length === 0) {
            return { javascript, sourcemap };
        }

        const calls = localizeCalls.concat(localize2Calls);
        const nlsKeys = calls.map((call) => call.key);
        const nlsMessages = calls.map((call) => call.value);
        const smc = new sm.SourceMapConsumer(sourcemap);
        const positionFrom = mappedPositionFrom.bind(null, sourcemap.sources[0]);

        // build patches
        const toPatch = (range: ISpan, content: string): IPatch => {
            const start = lcFrom(smc.generatedPositionFor(positionFrom(range.start)));
            const end = lcFrom(smc.generatedPositionFor(positionFrom(range.end)));
            return { span: { start, end }, content };
        };

        const patches = calls.map((call) => toPatch(call.keySpan, String(allNLSMessagesIndex++)));
        if (!options.preserveEnglish) {
            for (const call of localizeCalls) {
                patches.push(toPatch(call.valueSpan, 'null'));
            }
        }
        // Apply edits from the end, then pop them in source-map order.
        patches.sort(
            (a, b) => b.span.start.line - a.span.start.line || b.span.start.character - a.span.start.character
        );

        javascript = patchJavascript(patches, javascript);

        sourcemap = patchSourcemap(patches, sourcemap, smc);

        return { javascript, sourcemap, nlsKeys, nlsMessages };
    }

    function patchFile(
        javascriptFile: FileWithSourcemap,
        typescript: string,
        options: { preserveEnglish: boolean }
    ): File {
        // hack?
        const moduleId = javascriptFile.relative.replace(/\.js$/, '').replace(/\\/g, '/');

        const { javascript, sourcemap, nlsKeys, nlsMessages } = patch(
            typescript,
            javascriptFile.contents.toString(),
            javascriptFile.sourceMap,
            options
        );

        const result = fileFrom(javascriptFile, javascript);
        result.sourceMap = sourcemap;

        if (nlsKeys) {
            moduleToNLSKeys[moduleId] = nlsKeys;
            allNLSModulesAndKeys.push([
                moduleId,
                nlsKeys.map((nlsKey) => (typeof nlsKey === 'string' ? nlsKey : nlsKey.key))
            ]);
        }

        if (nlsMessages) {
            moduleToNLSMessages[moduleId] = nlsMessages;
            allNLSMessages.push(...nlsMessages);
        }

        return result;
    }

    return { moduleToNLSKeys, moduleToNLSMessages, allNLSMessages, allNLSModulesAndKeys, patchFile };
})();
