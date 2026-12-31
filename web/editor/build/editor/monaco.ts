/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import path from 'path';

import { BuildFile as File, readFiles, removeOutput, writeFiles } from '../core/buildFiles.ts';
import { copyCodicons } from '../core/codicons.ts';
import { filter } from '../core/fileTransforms.ts';
import { getVersion } from '../core/getVersion.ts';
import * as i18n from '../core/nls/i18n.ts';
import { nls } from '../core/nls/nls.ts';
import { through } from '../core/streams.ts';

import { buildBrowserLibraries } from '../core/browserLibraries.ts';
import rootPackage from '../../package.json' with { type: 'json' };
import monacoPackage from './packaging/package.json' with { type: 'json' };
import { compileEditor } from './compilation.ts';
import * as monacoapi from './monaco-api.ts';
import { applyMonacoConditionals } from './monacoConditionals.ts';
import * as standalone from './standalone.ts';

const root = path.resolve(import.meta.dirname, '../..');
const standaloneEnumsPath = path.join(root, 'src/vs/editor/common/standalone/standaloneEnums.ts');
const sha1 = getVersion(root);
const semver = monacoPackage.version;
const headerVersion = semver + '(' + sha1 + ')';

const BUNDLED_FILE_HEADER = [
    '/*!-----------------------------------------------------------',
    ' * Copyright (c) Microsoft Corporation. All rights reserved.',
    ' * Version: ' + headerVersion,
    ' * Released under the MIT license',
    ' * https://github.com/xLongLink/longlink/blob/main/LICENSE.editor',
    ' *-----------------------------------------------------------*/',
    ''
].join('\n');

async function extractEditorSrc() {
    copyCodicons();
    await buildBrowserLibraries();
    const sourcesRoot = path.join(root, 'src');

    const apiusages = monacoapi.execute().usageContent;
    const extrausages = fs.readFileSync(path.join(root, 'build', 'editor', 'packaging', 'monaco.usage.recipe')).toString();
    standalone.extractEditor({
        sourcesRoot,
        entryPoints: [
            'vs/editor/editor.main.ts',
            'vs/editor/editor.worker.start.ts',
            'vs/editor/common/services/editorWebWorkerMain.ts'
        ],
        inlineEntryPoints: [apiusages, extrausages],
        typings: [],
        additionalFilesToCopyOut: [
            'vs/base/browser/css.d.ts',
            'vs/base/browser/dompurify/dompurify.js',
            'vs/base/browser/dompurify/dompurify.d.ts',
            'vs/base/common/marked/marked.js',
            'vs/base/common/marked/marked.d.ts',
            'vs/base/common/jsonc-parser.js',
            'vs/base/common/jsonc-parser.d.ts'
        ],
        shakeLevel: 2, // 0-Files, 1-InnerFile, 2-ClassMembers
        importIgnorePattern: /\.css$/,
        transformSource(fileName, contents) {
            // The standalone package cannot depend on the application's source aliases.
            return applyMonacoConditionals(contents, fileName).replace(
                /(['"])@vswork\/(core|platform|editor)\/([^'"]+)\1/g,
                (_, quote, layer, file) => {
                    const folder = layer !== 'core' ? layer : ['amdX.js', 'nls.js'].includes(file) ? '' : 'base';
                    const target = path.join(sourcesRoot, 'vs', folder, file);
                    const relative = path.relative(path.dirname(fileName), target).replaceAll('\\', '/');
                    return quote + (relative.startsWith('.') ? relative : './' + relative) + quote;
                }
            );
        },
        destRoot: path.join(root, '.build/editor-src'),
        tsOutDir: '../monaco/esm/vs'
    });
}

async function compileEditorESM() {
    const src = '.build/editor-src';
    const out = '.build/monaco/esm';

    await pipeline(
        Readable.from(compileEditor(src)),
        nls({ preserveEnglish: true }),
        through(function (file: File) {
            if (file.sourceMap) {
                file.sourceMap.file = path.basename(file.path);
                this.push(
                    new File({
                        base: file.base,
                        path: `${file.path}.map`,
                        contents: Buffer.from(JSON.stringify(file.sourceMap))
                    })
                );
            }
            this.push(file);
        }),
        i18n.processNlsFiles({
            languageDirectory: path.join(root, '..', 'vscode-loc', 'i18n'),
            fileHeader: BUNDLED_FILE_HEADER,
            languages: [...i18n.defaultLanguages, ...i18n.extraLanguages]
        }),
        filter(['**', '!**/inlineEntryPoint*'], { dot: true }),
        writeFiles(out, 0o666 & ~process.umask())
    );
    await pipeline(
        readFiles([`${src}/**`, '!**/*.ts', '!**/tsconfig.json', '!**/inlineEntryPoint*'], { base: src }),
        writeFiles(out, 0o666 & ~process.umask())
    );
}

function toExternalDTS(contents: string) {
    const lines = contents.split(/\r\n|\r|\n/);
    let killNextCloseCurlyBrace = false;
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];

        if (killNextCloseCurlyBrace) {
            if ('}' === line) {
                lines[i] = '';
                killNextCloseCurlyBrace = false;
                continue;
            }

            if (line.indexOf('    ') === 0) {
                lines[i] = line.substr(4);
            } else if (line.charAt(0) === '\t') {
                lines[i] = line.substr(1);
            }

            continue;
        }

        if ('declare namespace monaco {' === line) {
            lines[i] = '';
            killNextCloseCurlyBrace = true;
            continue;
        }

        if (line.indexOf('declare namespace monaco.') === 0) {
            lines[i] = line.replace('declare namespace monaco.', 'export namespace ');
        }

        if (line.indexOf('declare var MonacoEnvironment') === 0) {
            lines[i] = `declare global {\n    var MonacoEnvironment: Environment | undefined;\n}`;
        }
    }
    return lines.join('\n').replace(/\n\n\n+/g, '\n\n');
}

async function writeEditorResources() {
    const output = path.join(root, '.build/monaco');
    const declarations = await fs.promises.readFile(path.join(root, 'src/vs/editor/monaco.d.ts'), 'utf8');
    if ('dependencies' in monacoPackage) throw new Error('Monaco dependencies are supplied by the workspace build');
    const manifest = {
        ...monacoPackage,
        private: false,
        repository: rootPackage.repository,
        bugs: rootPackage.bugs,
        dependencies: {
            marked: rootPackage.devDependencies.marked,
            dompurify: rootPackage.devDependencies.dompurify,
            '@vscode/diff': rootPackage.dependencies['@vscode/diff']
        }
    };
    await Promise.all([
        fs.promises.copyFile(path.join(root, '../../LICENSE.editor'), path.join(output, 'LICENSE')),
        Bun.write(path.join(output, 'monaco.d.ts'), declarations),
        Bun.write(path.join(output, 'esm/vs/editor/editor.api.d.ts'), toExternalDTS(declarations)),
        Bun.write(path.join(output, 'package.json'), JSON.stringify(manifest, null, 2)),
        Bun.write(
            path.join(output, 'version.txt'),
            `monaco-editor-core: https://github.com/xLongLink/longlink/tree/${sha1}/web/editor`
        )
    ]);
}

export async function packageEditor(name: string) {
    if (name === '--list') return console.log('editor-distro\nextract-editor-src\nmonacodts\nmonacodts-check');
    if (name === 'extract-editor-src' || name === 'editor-distro') {
        await removeOutput('.build/editor-src');
        await extractEditorSrc();
        if (name === 'extract-editor-src') return;
        await removeOutput('.build/monaco');
        await compileEditorESM();
        await writeEditorResources();
        return;
    }
    if (name !== 'monacodts' && name !== 'monacodts-check') throw new Error(`Unknown editor target: ${name}`);
    const result = monacoapi.execute();
    if (name === 'monacodts') {
        fs.writeFileSync(result.filePath, result.content);
        fs.writeFileSync(standaloneEnumsPath, result.enums);
        return;
    }
    const currentEnums = fs.readFileSync(standaloneEnumsPath).toString();
    const normalizedCurrentEnums = currentEnums.replace(/\r\n/g, '\n');
    const normalizedGeneratedEnums = result.enums.replace(/\r\n/g, '\n');
    if (!result.isTheSame || normalizedCurrentEnums !== normalizedGeneratedEnums) {
        throw new Error(
            'Monaco declarations are no longer up to date. Run `bun run --cwd web monaco monacodts` and commit the generated files.'
        );
    }
}

if (import.meta.main) {
    process.chdir(root);
    await packageEditor(process.argv[2] ?? 'editor-distro');
}
