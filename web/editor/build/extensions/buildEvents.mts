/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

let active = 0;
let failed = false;

function emit(event: 'start' | 'finish') {
    if (process.env.VSCODE_BUILD_EVENTS === '1') {
        console.log(JSON.stringify({ type: 'vscode.build', version: 1, event, success: event === 'finish' ? !failed : undefined }));
    }
}

export async function runBuildTask(task: () => Promise<void>) {
    if (active++ === 0) {
        failed = false;
        emit('start');
    }
    try {
        await task();
    } catch (error) {
        failed = true;
        throw error;
    } finally {
        if (--active === 0) emit('finish');
    }
}
