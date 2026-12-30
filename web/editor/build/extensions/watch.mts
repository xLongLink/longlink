/* SPDX-License-Identifier: MIT */

import path from 'node:path';

import { runTypeScript } from '../core/typescript.ts';
import { watchBuild } from '../core/watchBuild.ts';

export function checkProject(project: string, watch: boolean) {
    const check = () => runTypeScript(project, 'extensions', { quiet: !watch });
    if (!watch) return check();
    return watchBuild(path.dirname(project), check, (file, root) =>
        file === project || (/\.tsx?$/.test(file) && !/(^|\/)(dist|out)\//.test(path.relative(root, file)))
    );
}

if (import.meta.main) await checkProject(path.resolve(process.argv[2]), true);
