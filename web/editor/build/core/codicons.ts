/* SPDX-License-Identifier: MIT */

import fs from 'node:fs';
import path from 'node:path';

export function copyCodicons(root = process.cwd()): void {
    const source = require.resolve('@vscode/codicons/dist/codicon.ttf');
    const destination = path.join(root, '../src/ui/base/codicons/codicon/codicon.ttf');
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(source, destination);
}
