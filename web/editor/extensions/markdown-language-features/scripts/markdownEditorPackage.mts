/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFile, realpath } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

import type { BunPlugin } from 'bun';

function resolveExport(directory: string, name: string): string {
    try {
        const file = Bun.resolveSync(name, directory);
        if (!file.startsWith(directory + sep)) {
            throw new Error(`Resolved outside the selected Markdown editor package: ${file}`);
        }
        return file;
    } catch (cause) {
        throw new Error(`Could not resolve ${name} from ${directory}`, { cause });
    }
}

export async function resolveMarkdownEditorPackage(): Promise<{
    readonly directory?: string;
    readonly commandsUrl: string;
}> {
    const override = process.env.VSCODE_MARKDOWN_EDITOR_PATH;
    if (override === undefined) {
        return { commandsUrl: import.meta.resolve('@vscode/markdown-editor/commands') };
    }
    if (!override.trim()) {
        throw new Error('VSCODE_MARKDOWN_EDITOR_PATH must be a nonempty package directory.');
    }
    const directory = await realpath(resolve(override));
    const manifest: unknown = JSON.parse(await readFile(join(directory, 'package.json'), 'utf8'));
    if (
        !manifest ||
        typeof manifest !== 'object' ||
        !('name' in manifest) ||
        manifest.name !== '@vscode/markdown-editor'
    ) {
        throw new Error(`Not a Markdown editor package: ${directory}`);
    }
    if (
        !('exports' in manifest) ||
        !manifest.exports ||
        typeof manifest.exports !== 'object' ||
        Array.isArray(manifest.exports)
    ) {
        throw new Error(`Markdown editor package must declare exports for package self-reference: ${directory}`);
    }
    const commands = resolveExport(directory, '@vscode/markdown-editor/commands');
    return { directory, commandsUrl: pathToFileURL(commands).href };
}

export function markdownEditorOverridePlugin(directory: string): BunPlugin {
    return {
        name: 'markdown-editor-package-override',
        setup(build) {
            build.onResolve({ filter: /^@vscode\/markdown-editor(?:\/|$)/ }, (args) => ({
                path: resolveExport(directory, args.path)
            }));
        }
    };
}
