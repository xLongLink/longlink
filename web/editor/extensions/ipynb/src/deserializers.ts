/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type * as nbformat from '@jupyterlab/nbformat';
import {
    extensions,
    NotebookCellData,
    NotebookCellExecutionSummary,
    NotebookCellKind,
    NotebookCellOutput,
    NotebookCellOutputItem,
    NotebookData
} from 'vscode';

import { CellMetadata, CellOutputMetadata } from './common';
import { textMimeTypes } from './constants';

const jupyterLanguageToMonacoLanguageMapping = new Map([
    ['c#', 'csharp'],
    ['f#', 'fsharp'],
    ['q#', 'qsharp'],
    ['c++11', 'c++'],
    ['c++12', 'c++'],
    ['c++14', 'c++']
]);

export function getPreferredLanguage(metadata?: nbformat.INotebookMetadata) {
    const jupyterLanguage =
        metadata?.language_info?.name || (metadata?.kernelspec as unknown as { language: string })?.language;

    // Default to python language only if the Python extension is installed.
    const defaultLanguage = extensions.getExtension('ms-python.python')
        ? 'python'
        : extensions.getExtension('ms-dotnettools.dotnet-interactive-vscode')
          ? 'csharp'
          : 'python';

    // Note, whatever language is returned here, when the user selects a kernel, the cells (of blank documents) get updated based on that kernel selection.
    return translateKernelLanguageToMonaco(jupyterLanguage || defaultLanguage);
}

function translateKernelLanguageToMonaco(language: string): string {
    language = language.toLowerCase();
    if (language.length === 2 && language.endsWith('#')) {
        return `${language.substring(0, 1)}sharp`;
    }
    return jupyterLanguageToMonacoLanguageMapping.get(language) || language;
}

const orderOfMimeTypes = [
    'application/vnd.*',
    'application/vdom.*',
    'application/geo+json',
    'application/x-nteract-model-debug+json',
    'text/html',
    'application/javascript',
    'image/gif',
    'text/latex',
    'text/markdown',
    'image/png',
    'image/svg+xml',
    'image/jpeg',
    'application/json',
    'text/plain'
];

function isEmptyVendoredMimeType(outputItem: NotebookCellOutputItem) {
    if (outputItem.mime.startsWith('application/vnd.')) {
        try {
            return outputItem.data.byteLength === 0 || Buffer.from(outputItem.data).toString().length === 0;
        } catch {
            return false;
        }
    }
    return false;
}
function isMimeTypeMatch(value: string, compareWith: string) {
    if (value.endsWith('.*')) {
        value = value.substr(0, value.indexOf('.*'));
    }
    return compareWith.startsWith(value);
}

function sortOutputItemsBasedOnDisplayOrder(outputItems: NotebookCellOutputItem[]): NotebookCellOutputItem[] {
    return outputItems
        .map((item) => {
            let index = orderOfMimeTypes.findIndex((mime) => isMimeTypeMatch(mime, item.mime));
            // Sometimes we can have mime types with empty data, e.g. when using holoview we can have `application/vnd.holoviews_load.v0+json` with empty value.
            // & in these cases we have HTML/JS and those take precedence.
            // https://github.com/microsoft/vscode-jupyter/issues/6109
            if (isEmptyVendoredMimeType(item)) {
                index = -1;
            }
            index = index === -1 ? 100 : index;
            return { item, index };
        })
        .sort((outputItemA, outputItemB) => outputItemA.index - outputItemB.index)
        .map((item) => item.item);
}

/**
 * Concatenates a multiline string or an array of strings into a single string.
 * Also normalizes line endings to use LF (`\n`) instead of CRLF (`\r\n`).
 * Same is done in serializer as well.
 */
function concatMultilineCellSource(source: string | string[]): string {
    return concatMultilineString(source).replace(/\r\n/g, '\n');
}

function concatMultilineString(str: string | string[]): string {
    if (Array.isArray(str)) {
        let result = '';
        for (let i = 0; i < str.length; i += 1) {
            const s = str[i];
            if (i < str.length - 1 && !s.endsWith('\n')) {
                result = result.concat(`${s}\n`);
            } else {
                result = result.concat(s);
            }
        }

        return result;
    }
    return str.toString();
}

function convertJupyterOutputToBuffer(mime: string, value: unknown): NotebookCellOutputItem {
    const isJsonMime = mime === 'application/json' || mime.endsWith('+json');
    if (value === undefined || value === '' || (!value && !isJsonMime)) {
        return NotebookCellOutputItem.text('', mime);
    }
    try {
        if (
            (mime.startsWith('text/') || textMimeTypes.includes(mime)) &&
            (Array.isArray(value) || typeof value === 'string')
        ) {
            const stringValue = Array.isArray(value) ? concatMultilineString(value) : value;
            return NotebookCellOutputItem.text(stringValue, mime);
        } else if (mime.startsWith('image/') && typeof value === 'string' && mime !== 'image/svg+xml') {
            // Images in Jupyter are stored in base64 encoded format.
            // VS Code expects bytes when rendering images.
            if (typeof Buffer !== 'undefined' && typeof Buffer.from === 'function') {
                return new NotebookCellOutputItem(Buffer.from(value, 'base64'), mime);
            } else {
                const data = Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
                return new NotebookCellOutputItem(data, mime);
            }
        } else if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
            return NotebookCellOutputItem.text(JSON.stringify(value), mime);
        } else if (mime === 'application/json' || (isJsonMime && typeof value !== 'string')) {
            return NotebookCellOutputItem.json(value, mime);
        } else {
            // For everything else, treat the data as strings (or multi-line strings).
            value = Array.isArray(value) ? concatMultilineString(value) : value;
            return NotebookCellOutputItem.text(value as string, mime);
        }
    } catch (ex) {
        return NotebookCellOutputItem.error(ex instanceof Error ? ex : new Error(String(ex)));
    }
}

function isStringArray(value: unknown): value is string[] {
    return Array.isArray(value) && value.every((line) => typeof line === 'string');
}

function getNotebookCellMetadata(cell: nbformat.IRawCell | nbformat.IMarkdownCell | nbformat.ICodeCell): CellMetadata {
    // We put this only for VSC to display in diff view.
    // Else we don't use this.
    const cellMetadata: CellMetadata = {};
    if (cell.cell_type === 'code') {
        if (typeof cell.execution_count === 'number') {
            cellMetadata.execution_count = cell.execution_count;
        } else {
            cellMetadata.execution_count = null;
        }
    }

    if (cell.metadata) {
        cellMetadata.metadata = structuredClone(cell.metadata);
    }

    if (typeof cell.id === 'string') {
        cellMetadata.id = cell.id;
    }

    if (cell.cell_type !== 'code' && cell.attachments) {
        cellMetadata.attachments = structuredClone(cell.attachments);
    }
    return cellMetadata;
}

function getOutputMetadata(output: nbformat.IOutput): CellOutputMetadata {
    // Add on transient data if we have any. This should be removed by our save functions elsewhere.
    const metadata: CellOutputMetadata = { outputType: output.output_type };
    if (output.transient) {
        metadata.transient = output.transient;
    }

    switch (output.output_type) {
        case 'display_data':
        case 'execute_result':
        case 'update_display_data': {
            const count = output.execution_count;
            metadata.executionCount = typeof count === 'number' || count === null ? count : undefined;
            const data = output.metadata;
            metadata.metadata = data && typeof data === 'object' && !Array.isArray(data) ? structuredClone(data) : {};
            break;
        }
        default:
            break;
    }

    return metadata;
}

function translateDisplayDataOutput(output: nbformat.IOutput, metadata: CellOutputMetadata): NotebookCellOutput {
    // Metadata could be as follows:
    // We'll have metadata specific to each mime type as well as generic metadata.
    /*
	IDisplayData = {
		output_type: 'display_data',
		data: {
			'image/jpg': '/////'
			'image/png': '/////'
			'text/plain': '/////'
		},
		metadata: {
			'image/png': '/////',
			'background': true,
			'xyz': '///
		}
	}
	*/
    const items: NotebookCellOutputItem[] = [];
    if (output.data && typeof output.data === 'object') {
        for (const [key, value] of Object.entries(output.data)) {
            items.push(convertJupyterOutputToBuffer(key, value));
        }
    }

    return new NotebookCellOutput(sortOutputItemsBasedOnDisplayOrder(items), metadata);
}

export function jupyterCellOutputToCellOutput(output: nbformat.IOutput): NotebookCellOutput {
    const metadata = getOutputMetadata(output);
    switch (output.output_type) {
        case 'error': {
            const item = NotebookCellOutputItem.error({
                name: typeof output.ename === 'string' ? output.ename : '',
                message: typeof output.evalue === 'string' ? output.evalue : '',
                stack: isStringArray(output.traceback) ? output.traceback.join('\n') : ''
            });
            return new NotebookCellOutput([item], { ...metadata, originalError: output });
        }
        case 'stream': {
            const text = output.text;
            const value = concatMultilineString(typeof text === 'string' || isStringArray(text) ? text : '');
            const item =
                output.name === 'stderr' ? NotebookCellOutputItem.stderr(value) : NotebookCellOutputItem.stdout(value);
            return new NotebookCellOutput([item], metadata);
        }
        default:
            return translateDisplayDataOutput(output, metadata);
    }
}

function createNotebookCellDataFromRawCell(cell: nbformat.IRawCell): NotebookCellData {
    const cellData = new NotebookCellData(NotebookCellKind.Code, concatMultilineCellSource(cell.source), 'raw');
    cellData.outputs = [];
    cellData.metadata = getNotebookCellMetadata(cell);
    return cellData;
}
function createNotebookCellDataFromMarkdownCell(cell: nbformat.IMarkdownCell): NotebookCellData {
    const cellData = new NotebookCellData(NotebookCellKind.Markup, concatMultilineCellSource(cell.source), 'markdown');
    cellData.outputs = [];
    cellData.metadata = getNotebookCellMetadata(cell);
    return cellData;
}
function createNotebookCellDataFromCodeCell(cell: nbformat.ICodeCell, cellLanguage: string): NotebookCellData {
    const cellOutputs = Array.isArray(cell.outputs) ? cell.outputs : [];
    const outputs = cellOutputs.map(jupyterCellOutputToCellOutput);
    const hasExecutionCount = typeof cell.execution_count === 'number' && cell.execution_count > 0;

    const source = concatMultilineCellSource(cell.source);

    const executionSummary: NotebookCellExecutionSummary = hasExecutionCount
        ? { executionOrder: cell.execution_count as number }
        : {};

    const vscodeCustomMetadata = cell.metadata?.vscode;
    const cellLanguageId =
        vscodeCustomMetadata &&
        typeof vscodeCustomMetadata === 'object' &&
        !Array.isArray(vscodeCustomMetadata) &&
        typeof vscodeCustomMetadata.languageId === 'string'
            ? vscodeCustomMetadata.languageId
            : cellLanguage;
    const cellData = new NotebookCellData(NotebookCellKind.Code, source, cellLanguageId);

    cellData.outputs = outputs;
    cellData.metadata = getNotebookCellMetadata(cell);
    cellData.executionSummary = executionSummary;
    return cellData;
}

function createNotebookCellDataFromJupyterCell(
    cellLanguage: string,
    cell: nbformat.IBaseCell
): NotebookCellData | undefined {
    switch (cell.cell_type) {
        case 'raw': {
            return createNotebookCellDataFromRawCell(cell as nbformat.IRawCell);
        }
        case 'markdown': {
            return createNotebookCellDataFromMarkdownCell(cell as nbformat.IMarkdownCell);
        }
        case 'code': {
            return createNotebookCellDataFromCodeCell(cell as nbformat.ICodeCell, cellLanguage);
        }
    }

    return undefined;
}

/**
 * Converts a NotebookModel into VS Code format.
 */
export function jupyterNotebookModelToNotebookData(
    notebookContent: Partial<nbformat.INotebookContent>,
    preferredLanguage: string
): NotebookData {
    const notebookContentWithoutCells = { ...notebookContent, cells: [] };
    if (!Array.isArray(notebookContent.cells)) {
        throw new Error('Notebook content is missing cells');
    }

    const cells = notebookContent.cells
        .map((cell) => createNotebookCellDataFromJupyterCell(preferredLanguage, cell))
        .filter((item): item is NotebookCellData => !!item);

    const notebookData = new NotebookData(cells);
    notebookData.metadata = notebookContentWithoutCells;
    return notebookData;
}
