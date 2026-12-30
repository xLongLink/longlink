/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import fs from 'fs';
import path from 'path';

import { BuildFile as File } from '../buildFiles.ts';
import buildLog, { style } from '../log.ts';
import { through, type ThroughStream } from '../streams.ts';
import { serializeNlsData } from './nlsMessages.ts';

function log(message: string): void {
    buildLog(style('green', '[i18n]'), message);
}

export interface Language {
    id: string; // language id, e.g. zh-tw, de
    translationId?: string; // language id used in translation tools, e.g. zh-hant, de (optional, if not set, the id is used)
    folderName?: string; // language specific folder name, e.g. cht, deu  (optional, if not set, the id is used)
}

export const defaultLanguages: Language[] = [
    { id: 'zh-tw', folderName: 'cht', translationId: 'zh-hant' },
    { id: 'zh-cn', folderName: 'chs', translationId: 'zh-hans' },
    { id: 'ja', folderName: 'jpn' },
    { id: 'ko', folderName: 'kor' },
    { id: 'de', folderName: 'deu' },
    { id: 'fr', folderName: 'fra' },
    { id: 'es', folderName: 'esn' },
    { id: 'ru', folderName: 'rus' },
    { id: 'it', folderName: 'ita' }
];

// languages requested by the community
export const extraLanguages: Language[] = [
    { id: 'pt-br', folderName: 'ptb', translationId: 'pt-BR' },
    { id: 'tr', folderName: 'trk' },
    { id: 'cs' },
    { id: 'pl' }
];

type NLSKeysFormat = [string /* module ID */, string[] /* keys */];

function isNLSKeysFormat(value: unknown): value is NLSKeysFormat {
    if (value === undefined) {
        return false;
    }

    const candidate = value as NLSKeysFormat;
    return Array.isArray(candidate) && Array.isArray(candidate[1]);
}

interface I18nFormat {
    version: string;
    contents: { [module: string]: { [messageKey: string]: string } };
}

function sortLanguages(languages: Language[]): Language[] {
    return languages.sort((a: Language, b: Language): number => {
        return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
}

function stripComments(content: string): string {
    // Copied from stripComments.js
    //
    // First group matches a double quoted string
    // Second group matches a single quoted string
    // Third group matches a multi line comment
    // Forth group matches a single line comment
    // Fifth group matches a trailing comma
    const regexp =
        /("[^"\\]*(?:\\.[^"\\]*)*")|('[^'\\]*(?:\\.[^'\\]*)*')|(\/\*[^/*]*(?:(?:\*|\/)[^/*]*)*?\*\/)|(\/{2,}.*?(?:(?:\r?\n)|$))|(,\s*[}\]])/g;
    const result = content.replace(regexp, (match, _m1: string, _m2: string, m3: string, m4: string, m5: string) => {
        // Only one of m1, m2, m3, m4, m5 matches
        if (m3) {
            // A block comment. Replace with nothing
            return '';
        } else if (m4) {
            // Since m4 is a single line comment is is at least of length 2 (e.g. //)
            // If it ends in \r?\n then keep it.
            const length = m4.length;
            if (m4[length - 1] === '\n') {
                return m4[length - 2] === '\r' ? '\r\n' : '\n';
            } else {
                return '';
            }
        } else if (m5) {
            // Remove the trailing comma
            return match.substring(1);
        } else {
            // We match a string
            return match;
        }
    });
    return result;
}

interface NLSBundleOptions {
    languageDirectory: string;
    fileHeader: string;
    languages: Language[];
}

function processCoreBundleFormat(
    base: string,
    { languageDirectory, fileHeader, languages }: NLSBundleOptions,
    json: NLSKeysFormat,
    emitter: ThroughStream
) {
    const hasLanguageDirectory = fs.existsSync(languageDirectory);
    if (!hasLanguageDirectory) {
        log(`No VS Code localization repository found. Looking at ${languageDirectory}`);
        log(`To bundle translations please check out the vscode-loc repository as a sibling of the vscode repository.`);
    }
    const sortedLanguages = sortLanguages(languages);
    sortedLanguages.forEach((language) => {
        if (process.env['VSCODE_BUILD_VERBOSE']) {
            log(`Generating nls bundles for: ${language.id}`);
        }

        const languageFolderName = language.translationId || language.id;
        const i18nFile = path.join(
            languageDirectory,
            `vscode-language-pack-${languageFolderName}`,
            'translations',
            'main.i18n.json'
        );
        let allMessages: I18nFormat | undefined;
        if (fs.existsSync(i18nFile)) {
            const content = stripComments(fs.readFileSync(i18nFile, 'utf8'));
            allMessages = JSON.parse(content) as I18nFormat;
        } else if (hasLanguageDirectory) {
            buildLog.warn(style('green', '[i18n]'), `No translations found for ${language.id}. Looking at ${i18nFile}`);
        }

        const nlsResult: Array<string | undefined> = [];
        for (const [moduleId, nlsKeys] of json) {
            const moduleTranslations = allMessages?.contents[moduleId];
            for (const nlsKey of nlsKeys) {
                nlsResult.push(moduleTranslations?.[nlsKey]); // pushing `undefined` is fine, as we keep english strings as fallback for monaco editor in the build
            }
        }

        emitter.push(
            new File({
                contents: Buffer.from(`${fileHeader}
globalThis._VSCODE_NLS_MESSAGES=${serializeNlsData(nlsResult)};
globalThis._VSCODE_NLS_LANGUAGE=${serializeNlsData(language.id)};`),
                base,
                path: `${base}/nls.messages.${language.id}.js`
            })
        );
    });
}

export function processNlsFiles(opts: NLSBundleOptions): ThroughStream {
    return through(function (this: ThroughStream, file: File) {
        const fileName = path.basename(file.path);
        if (fileName === 'nls.keys.json') {
            try {
                const contents = file.contents.toString('utf8');
                const json: unknown = JSON.parse(contents);
                if (isNLSKeysFormat(json)) {
                    processCoreBundleFormat(file.base, opts, json, this);
                }
            } catch (error) {
                this.emit('error', `Failed to read component file: ${error}`);
            }
        }
        this.push(file);
    });
}
