/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable, EventEmitter, Uri, workspace } from 'vscode';
import { Utils } from 'vscode-uri';

export function getCustomDataSource(toDispose: Disposable[]) {
    const workspaceUris = new Set<string>();
    collectInWorkspaces(workspaceUris);
    const onChange = new EventEmitter<void>();
    toDispose.push(onChange);
    toDispose.push(
        workspace.onDidChangeConfiguration((e) => {
            if (e.affectsConfiguration('html.customData')) {
                workspaceUris.clear();
                collectInWorkspaces(workspaceUris);
                onChange.fire();
            }
        })
    );

    toDispose.push(
        workspace.onDidChangeTextDocument((e) => {
            const path = e.document.uri.toString();
            if (workspaceUris.has(path)) {
                onChange.fire();
            }
        })
    );

    return {
        get uris() {
            return [...workspaceUris];
        },
        get onDidChange() {
            return onChange.event;
        },
        getContent(uriString: string): Thenable<string> {
            const uri = Uri.parse(uriString);
            return workspace.openTextDocument(uri).then((doc) => {
                return doc.getText();
            });
        }
    };
}

function isURI(uriOrPath: string) {
    return /^(?<scheme>\w[\w\d+.-]*):/.test(uriOrPath);
}

function collectInWorkspaces(workspaceUris: Set<string>): void {
    const workspaceFolders = workspace.workspaceFolders;

    if (!workspaceFolders) {
        return;
    }

    const collect = (uriOrPaths: string[] | undefined, rootFolder: Uri) => {
        if (Array.isArray(uriOrPaths)) {
            for (const uriOrPath of uriOrPaths) {
                if (typeof uriOrPath === 'string') {
                    if (!isURI(uriOrPath)) {
                        // path in the workspace
                        workspaceUris.add(Utils.resolvePath(rootFolder, uriOrPath).toString());
                    } else {
                        // external uri
                        workspaceUris.add(uriOrPath);
                    }
                }
            }
        }
    };

    for (let i = 0; i < workspaceFolders.length; i++) {
        const folderUri = workspaceFolders[i].uri;
        const allHtmlConfig = workspace.getConfiguration('html', folderUri);
        const customDataInspect = allHtmlConfig.inspect<string[]>('customData');
        if (customDataInspect) {
            collect(customDataInspect.workspaceFolderValue, folderUri);
            if (i === 0) {
                if (workspace.workspaceFile) {
                    collect(customDataInspect.workspaceValue, workspace.workspaceFile);
                }
                collect(customDataInspect.globalValue, folderUri);
            }
        }
    }
}
