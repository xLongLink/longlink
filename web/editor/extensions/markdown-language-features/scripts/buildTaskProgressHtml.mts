/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import path from 'node:path';

export async function buildTaskProgressHtml(taskProgressDir: string): Promise<string> {
    const guest = await Bun.build({
        entrypoints: [path.join(taskProgressDir, 'taskProgressGuest.ts')],
        format: 'iife',
        target: 'browser',
        minify: true
    });
    const template = await Bun.file(path.join(taskProgressDir, 'taskProgress.html')).text();
    const script = await guest.outputs[0].text();
    return template.replace(
        '<script src="./taskProgressGuest.ts"></script>',
        () => `<script>${script.replace(/<\/script/gi, '<\\/script')}</script>`
    );
}
