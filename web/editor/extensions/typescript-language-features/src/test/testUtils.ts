/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import { join } from 'path';

import * as vscode from 'vscode';

export function rndName() {
    let name = '';
    const possible = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    for (let i = 0; i < 10; i++) {
        name += possible.charAt(Math.floor(Math.random() * possible.length));
    }
    return name;
}

export function createRandomFile(contents = '', fileExtension = 'txt'): Thenable<vscode.Uri> {
    return new Promise((resolve, reject) => {
        const tmpFile = join(os.tmpdir(), rndName() + '.' + fileExtension);
        fs.writeFile(tmpFile, contents, (error) => {
            if (error) {
                return reject(error);
            }

            resolve(vscode.Uri.file(tmpFile));
        });
    });
}

export function deleteFile(file: vscode.Uri): Thenable<boolean> {
    return new Promise((resolve, reject) => {
        fs.unlink(file.fsPath, (err) => {
            if (err) {
                reject(err);
            } else {
                resolve(true);
            }
        });
    });
}

export const CURSOR = '$$CURSOR$$';

export function withRandomFileEditor(
    contents: string,
    fileExtension: string,
    run: (editor: vscode.TextEditor, doc: vscode.TextDocument) => Thenable<void>
): Thenable<boolean> {
    const cursorIndex = contents.indexOf(CURSOR);
    return createRandomFile(contents.replace(CURSOR, ''), fileExtension).then((file) => {
        return vscode.workspace.openTextDocument(file).then((doc) => {
            return vscode.window.showTextDocument(doc).then((editor) => {
                if (cursorIndex >= 0) {
                    const pos = doc.positionAt(cursorIndex);
                    editor.selection = new vscode.Selection(pos, pos);
                }
                return run(editor, doc).then((_) => {
                    if (doc.isDirty) {
                        return doc.save().then(() => {
                            return deleteFile(file);
                        });
                    } else {
                        return deleteFile(file);
                    }
                });
            });
        });
    });
}

export const wait = (ms: number) =>
    new Promise<void>((resolve) => {
        setTimeout(() => resolve(), ms);
    });

export const joinLines = (...args: string[]) => args.join(os.platform() === 'win32' ? '\r\n' : '\n');

export async function createTestEditor(uri: vscode.Uri, ...lines: string[]) {
    const document = await vscode.workspace.openTextDocument(uri);
    const editor = await vscode.window.showTextDocument(document);
    const text = joinLines(...lines);
    const cursor = text.indexOf('$0');
    await editor.edit((builder) => builder.replace(new vscode.Range(0, 0, 1000, 0), text.replace('$0', '')));
    if (cursor >= 0) {
        const position = document.positionAt(cursor);
        editor.selection = new vscode.Selection(position, position);
    }
    return editor;
}

export function assertEditorContents(editor: vscode.TextEditor, expectedDocContent: string, message?: string): void {
    const cursorIndex = expectedDocContent.indexOf(CURSOR);

    assert.strictEqual(editor.document.getText(), expectedDocContent.replace(CURSOR, ''), message);

    if (cursorIndex >= 0) {
        const expectedCursorPos = editor.document.positionAt(cursorIndex);
        assert.deepStrictEqual(
            { line: editor.selection.active.line, character: editor.selection.active.character },
            { line: expectedCursorPos.line, character: expectedCursorPos.character },
            'Cursor position'
        );
    }
}

export type VsCodeConfiguration = { [key: string]: unknown };

export async function updateConfig(
    documentUri: vscode.Uri,
    newConfig: VsCodeConfiguration
): Promise<VsCodeConfiguration> {
    const oldConfig: VsCodeConfiguration = {};
    const config = vscode.workspace.getConfiguration(undefined, documentUri);

    for (const configKey of Object.keys(newConfig)) {
        oldConfig[configKey] = config.get(configKey);
        await new Promise<void>((resolve, reject) => {
            config
                .update(configKey, newConfig[configKey], vscode.ConfigurationTarget.Global)
                .then(() => resolve(), reject);
        });
    }
    return oldConfig;
}

export const Config = Object.freeze({
    autoClosingBrackets: 'editor.autoClosingBrackets',
    insertMode: 'editor.suggest.insertMode',
    suggestSelection: 'editor.suggestSelection',
    quoteStyle: 'js/ts.preferences.quoteStyle'
} as const);

export const insertModesValues = Object.freeze(['insert', 'replace']);

export async function enumerateConfig(
    documentUri: vscode.Uri,
    configKey: string,
    values: readonly string[],
    f: (message: string) => Promise<void>
): Promise<void> {
    for (const value of values) {
        const newConfig = { [configKey]: value };
        await updateConfig(documentUri, newConfig);
        await f(JSON.stringify(newConfig));
    }
}

export function onChangedDocument(documentUri: vscode.Uri, disposables: vscode.Disposable[]) {
    return new Promise<vscode.TextDocument>((resolve) => {
        vscode.workspace.onDidChangeTextDocument(
            (e) => {
                if (e.document.uri.toString() === documentUri.toString()) {
                    resolve(e.document);
                }
            },
            undefined,
            disposables
        );
    });
}

export async function retryUntilDocumentChanges(
    documentUri: vscode.Uri,
    options: { retries: number; timeout: number },
    disposables: vscode.Disposable[],
    exec: () => Thenable<unknown>
) {
    let changed: vscode.TextDocument | undefined;
    const listener = vscode.workspace.onDidChangeTextDocument(
        (event) => {
            if (event.document.uri.toString() === documentUri.toString()) {
                changed = event.document;
            }
        },
        undefined,
        disposables
    );
    try {
        for (let i = 0; i < options.retries && !changed; ++i) {
            await wait(options.timeout);
            if (!changed) await exec();
        }
        return changed;
    } finally {
        listener.dispose();
    }
}
