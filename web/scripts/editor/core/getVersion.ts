/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { spawnSync } from 'node:child_process';

export function getVersion(root = import.meta.dir): string | undefined {
    const version = process.env.BUILD_SOURCEVERSION?.trim();
    if (version && /^[0-9a-f]{40}$/i.test(version)) {
        return version;
    }
    const result = spawnSync('git', ['rev-parse', '--verify', 'HEAD'], { cwd: root, encoding: 'utf8' });
    return result.status === 0 ? result.stdout.trim() : undefined;
}
