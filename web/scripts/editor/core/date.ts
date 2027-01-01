/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import path from 'path';

import { spawnSync } from 'bun';

const root = path.join(import.meta.dirname, '../..');

/**
 * Get the ISO date for the build. Uses the git commit date of HEAD
 * so that independent builds on different machines produce the same
 * timestamp (required for deterministic builds, e.g. macOS Universal).
 */
export function getGitCommitDate(): string {
    try {
        const result = spawnSync(['git', 'log', '-1', '--format=%cI', 'HEAD'], { cwd: root });
        if (result.success) {
            return result.stdout.toString().trim();
        }
    } catch {
        // Git is optional in source archives.
    }
    return new Date().toISOString();
}
