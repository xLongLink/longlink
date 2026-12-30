/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import fs from 'fs';
import { createRequire } from 'node:module';
import path from 'path';

const root = fs.realpathSync(path.resolve(import.meta.dirname, '../..'));

function dependencyNames(value: unknown, file: string): string[] {
    if (value === undefined) {
        return [];
    }
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new Error(`Expected a dependency map in ${file}`);
    }
    return Object.keys(value);
}

/** The browser ships a single flat node_modules tree, even with a nested install. */
export function getProductionDependencies(folderPath: string, entryDependencies: Record<string, string>) {
    const project = fs.realpathSync(folderPath);
    const result = new Map<string, string>();
    const queue = new Set([project]);
    for (const source of queue) {
        const file = path.join(source, 'package.json');
        const manifest: unknown =
            source === project
                ? { dependencies: entryDependencies }
                : JSON.parse(fs.readFileSync(file, 'utf8'));
        if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
            throw new Error(`Invalid package manifest: ${file}`);
        }
        const required = dependencyNames('dependencies' in manifest ? manifest.dependencies : undefined, file);
        const optional = new Set(
            dependencyNames('optionalDependencies' in manifest ? manifest.optionalDependencies : undefined, file)
        );
        const locations = createRequire(file)
            .resolve.paths('package')!
            .filter((dir) => dir.startsWith(project + path.sep) || dir.startsWith(root + path.sep));
        for (const name of new Set([...required, ...optional])) {
            const location = locations
                .map((dir) => path.join(dir, name))
                .find((dir) => fs.existsSync(path.join(dir, 'package.json')));
            if (!location) {
                if (optional.has(name)) {
                    continue;
                }
                throw new Error(`Missing dependency ${name} of ${file}`);
            }
            const dependency = fs.realpathSync(location);
            const existing = result.get(name);
            if (existing && existing !== dependency) {
                throw new Error(`Cannot package both ${existing} and ${dependency} as node_modules/${name}.`);
            }
            result.set(name, dependency);
            queue.add(dependency);
        }
    }
    return [...result].sort(([a], [b]) => a.localeCompare(b));
}
