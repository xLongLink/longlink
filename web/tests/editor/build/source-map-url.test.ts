/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { suite, test } from 'node:test';
import * as path from 'path';

import { rewriteSourceMappingURL } from '@web/scripts/editor/workbench/source-map-url.ts';

suite('rewriteSourceMappingURL', () => {
    const sourceMapBaseUrl = 'https://main.vscode-cdn.net/sourcemaps/commit/core';
    const content = {
        js: 'console.log("test");\n//# sourceMappingURL=main.js.map\n',
        css: 'body { color: red; }\n/*# sourceMappingURL=main.css.map */\n'
    };

    for (const { name, paths, outDir } of [
        { name: 'Windows', paths: path.win32, outDir: 'C:\\repo\\out' },
        { name: 'POSIX', paths: path.posix, outDir: '/repo/out' }
    ]) {
        for (const directories of [[], ['vs', 'workbench', 'api', 'node']]) {
            const location = directories.length > 0 ? 'nested' : 'root-level';
            const relativeJsPath = paths.relative(outDir, paths.join(outDir, ...directories, 'main.js'));
            const relativeCssPath = paths.relative(outDir, paths.join(outDir, ...directories, 'main.css'));
            const urlPath = [...directories, 'main'].join('/');

            test(`${name} ${location} source-map URLs use forward slashes`, () => {
                assert.deepStrictEqual(
                    {
                        js: rewriteSourceMappingURL(content.js, relativeJsPath, sourceMapBaseUrl),
                        css: rewriteSourceMappingURL(content.css, relativeCssPath, sourceMapBaseUrl)
                    },
                    {
                        js: `console.log("test");\n//# sourceMappingURL=${sourceMapBaseUrl}/${urlPath}.js.map\n`,
                        css: `body { color: red; }\n/*# sourceMappingURL=${sourceMapBaseUrl}/${urlPath}.css.map*/\n`
                    }
                );
            });

            for (const baseUrl of [undefined, '']) {
                test(`${name} ${location} comments are unchanged with an ${baseUrl === undefined ? 'omitted' : 'empty'} CDN URL`, () => {
                    assert.deepStrictEqual(
                        {
                            js: rewriteSourceMappingURL(content.js, relativeJsPath, baseUrl),
                            css: rewriteSourceMappingURL(content.css, relativeCssPath, baseUrl)
                        },
                        content
                    );
                });
            }
        }
    }

    for (const loader of ['js', 'css']) {
        test(`rewrites linked comments emitted by Bun for minified ${loader}`, async () => {
            const file = `nested/main.${loader}`;
            const result = await Bun.build({
                entrypoints: [file],
                files: { [file]: loader === 'js' ? 'console.log("test");' : 'body { color: red; }' },
                minify: true,
                sourcemap: 'linked'
            });
            const original = await result.outputs[0].text();
            const url = `${sourceMapBaseUrl}/${file}.map`;
            assert.ok(
                rewriteSourceMappingURL(original, file, sourceMapBaseUrl).endsWith(
                    loader === 'js' ? `//# sourceMappingURL=${url}\n` : `/*# sourceMappingURL=${url}*/\n`
                )
            );
        });
    }

    test('does not add missing source-map comments', () => {
        assert.deepStrictEqual(
            {
                js: rewriteSourceMappingURL('console.log("test");\n', 'main.js', sourceMapBaseUrl),
                css: rewriteSourceMappingURL('body { color: red; }\n', 'main.css', sourceMapBaseUrl)
            },
            { js: 'console.log("test");\n', css: 'body { color: red; }\n' }
        );
    });
});
