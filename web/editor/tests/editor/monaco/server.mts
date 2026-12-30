/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { join } from 'node:path';

export function serve(rootDir: string) {
    const files = new Map<string, Bun.BunFile>();
    for (const file of new Bun.Glob('**/*').scanSync(rootDir)) {
        files.set('/' + file.replaceAll('\\', '/'), Bun.file(join(rootDir, file)));
    }
    return Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        fetch(request) {
            const file = files.get(new URL(request.url).pathname);
            return file ? new Response(file) : new Response(null, { status: 404 });
        }
    });
}
