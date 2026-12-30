/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { FileRename, RequestType } from 'vscode-languageclient';
import type * as lsp from 'vscode-languageserver-types';
import type * as md from 'vscode-markdown-languageservice';

export type ResolvedDocumentLinkTarget =
    | { readonly kind: 'file'; readonly uri: vscode.Uri; positionOrRange?: lsp.Position | lsp.Range; fragment?: string }
    | { readonly kind: 'folder'; readonly uri: vscode.Uri }
    | { readonly kind: 'external'; readonly uri: vscode.Uri };

//#region From server
export const parse = new RequestType<{ uri: string; text?: string }, md.Token[], unknown>('markdown/parse');

export const fs_readFile = new RequestType<{ uri: string }, number[], unknown>('markdown/fs/readFile');
export const fs_readDirectory = new RequestType<{ uri: string }, [string, { isDirectory: boolean }][], unknown>(
    'markdown/fs/readDirectory'
);
export const fs_stat = new RequestType<{ uri: string }, { isDirectory: boolean } | undefined, unknown>(
    'markdown/fs/stat'
);

export const fs_watcher_create = new RequestType<
    { id: number; uri: string; options: md.FileWatcherOptions; watchParentDirs: boolean },
    void,
    unknown
>('markdown/fs/watcher/create');
export const fs_watcher_delete = new RequestType<{ id: number }, void, unknown>('markdown/fs/watcher/delete');

export const findMarkdownFilesInWorkspace = new RequestType<Record<string, never>, string[], unknown>(
    'markdown/findMarkdownFilesInWorkspace'
);
//#endregion

//#region To server
export const getReferencesToFileInWorkspace = new RequestType<{ uri: string }, lsp.Location[], unknown>(
    'markdown/getReferencesToFileInWorkspace'
);
export const getEditForFileRenames = new RequestType<
    Array<FileRename>,
    { participatingRenames: readonly FileRename[]; edit: lsp.WorkspaceEdit },
    unknown
>('markdown/getEditForFileRenames');

export const prepareUpdatePastedLinks = new RequestType<{ uri: string; ranges: lsp.Range[] }, string, unknown>(
    'markdown/prepareUpdatePastedLinks'
);
export const getUpdatePastedLinksEdit = new RequestType<
    { pasteIntoDoc: string; metadata: string; edits: lsp.TextEdit[] },
    lsp.TextEdit[] | undefined,
    unknown
>('markdown/getUpdatePastedLinksEdit');

export const fs_watcher_onChange = new RequestType<
    { id: number; uri: string; kind: 'create' | 'change' | 'delete' },
    void,
    unknown
>('markdown/fs/watcher/onChange');

export const resolveLinkTarget = new RequestType<
    { linkText: string; uri: string },
    ResolvedDocumentLinkTarget | undefined,
    unknown
>('markdown/resolveLinkTarget');
//#endregion
