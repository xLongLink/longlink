/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import path from 'node:path';

import { BuildFile as File } from './buildFiles.ts';
import { createGlobFilter } from './glob.ts';
import { mapStreamSync } from './streams.ts';

export function matchesFile(pattern: string | string[], dot = false) {
    const match = createGlobFilter(typeof pattern === 'string' ? [pattern] : pattern, dot);
    return (file: File) => {
        const relative = path.relative(file.cwd, file.path);
        return match((relative.startsWith(`..${path.sep}`) ? file.path : relative).replaceAll('\\', '/'));
    };
}

export function filter(pattern: string | string[], options?: { dot?: boolean }) {
    const matches = matchesFile(pattern, options?.dot);
    return mapStreamSync<File, File | undefined>((file) => (matches(file) ? file : undefined));
}

interface FileName {
    dirname: string;
    basename: string;
    extname: string;
}

export function rename(update: string | ((name: FileName) => void)) {
    return mapStreamSync<File, File>((file) => {
        if (typeof update === 'string') {
            file.path = path.join(file.base, update);
        } else {
            const { dir, name, ext } = path.parse(file.relative);
            const target = { dirname: dir || '.', basename: name, extname: ext };
            update(target);
            file.path = path.join(file.base, target.dirname, target.basename + target.extname);
        }
        return file;
    });
}
