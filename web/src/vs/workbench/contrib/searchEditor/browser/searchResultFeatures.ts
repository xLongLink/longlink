/* SPDX-License-Identifier: MIT */

import { Disposable } from '@vswork/core/common/lifecycle.js';
import { isAbsolute } from '@vswork/core/common/path.js';
import { URI } from '@vswork/core/common/uri.js';
import { Range } from '@vswork/editor/common/core/range.js';
import { CompletionItemKind, SymbolKind } from '@vswork/editor/common/languages.js';
import { ITextModel } from '@vswork/editor/common/model.js';
import { ILanguageFeaturesService } from '@vswork/editor/common/services/languageFeatures.js';
import { Extensions, IConfigurationRegistry } from '@vswork/platform/configuration/common/configurationRegistry.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';
import { IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';

import { registerWorkbenchContribution2, WorkbenchPhase } from '@/vs/workbench/common/contributions.js';
import { IPathService } from '@/vs/workbench/services/path/common/pathService.js';
import { SEARCH_ELIDED_PREFIX, SEARCH_ELIDED_SUFFIX, SEARCH_RESULT_LANGUAGE_ID } from '@/vs/workbench/services/search/common/search.js';
import { FILE_LINE_REGEX, RESULT_LINE_REGEX } from '@/vs/workbench/contrib/searchEditor/browser/constants.js';

Registry.as<IConfigurationRegistry>(Extensions.Configuration).registerDefaultConfigurations([
    { overrides: { '[search-result]': { 'editor.lineNumbers': 'off' } } }
]);

const directives = ['# Query:', '# Flags:', '# Including:', '# Excluding:', '# ContextLines:'];
const flags = ['RegExp', 'CaseSensitive', 'IgnoreExcludeSettings', 'WordMatch', 'OpenEditors'];
const elision = new RegExp(`${SEARCH_ELIDED_PREFIX}(\\d+)${SEARCH_ELIDED_SUFFIX}`, 'g');

function* files(model: ITextModel) {
    for (let line = 1; line <= model.getLineCount(); line++) {
        const match = FILE_LINE_REGEX.exec(model.getLineContent(line));
        if (match) yield { path: match[1], range: new Range(line, 1, line, match[1].length + 1) };
    }
}

class SearchResultFeatures extends Disposable {
    constructor(
        @ILanguageFeaturesService features: ILanguageFeaturesService,
        @IWorkspaceContextService workspace: IWorkspaceContextService,
        @IPathService paths: IPathService
    ) {
        super();
        const resolve = (path: string, model: ITextModel) => {
            if (path.startsWith('(Settings) ')) return URI.file(path.slice(11)).with({ scheme: 'vscode-userdata' });
            if (/^[/\\]Untitled-\d+$/.test(path)) return URI.from({ scheme: 'untitled', path: path.slice(1) });
            if (path.startsWith('~/')) return URI.joinPath(paths.userHome({ preferLocal: true }), path.slice(2));
            if (isAbsolute(path)) return URI.file(path);
            const folders = workspace.getWorkspace().folders;
            const named = /^(.*) • (.*)$/.exec(path);
            const folder = named ? folders.find(f => f.name === named[1])
                : folders.length === 1 ? folders[0] : workspace.getWorkspaceFolder(model.uri);
            return folder && URI.joinPath(folder.uri, named?.[2] ?? path);
        };
        const selector = SEARCH_RESULT_LANGUAGE_ID;
        this._register(features.linkProvider.register(selector, {
            provideLinks(model) {
                const links = [];
                for (const { path, range } of files(model)) {
                    const url = resolve(path, model);
                    if (url) links.push({ range, url });
                }
                return { links };
            }
        }));
        this._register(features.documentSymbolProvider.register(selector, {
            provideDocumentSymbols(model) {
                return Array.from(files(model), ({ path, range }) => ({
                    name: path, kind: SymbolKind.File, range, selectionRange: range, tags: [], detail: ''
                }));
            }
        }));
        this._register(features.definitionProvider.register(selector, {
            provideDefinition(model, position) {
                let header = position.lineNumber;
                while (header > 0 && !FILE_LINE_REGEX.test(model.getLineContent(header))) header--;
                if (!header) return;
                const uri = resolve(model.getLineContent(header).slice(0, -1), model);
                if (!uri) return;
                const targets = [];
                const onHeader = position.lineNumber === header;
                for (let i = onHeader ? header + 1 : position.lineNumber; i <= model.getLineCount(); i++) {
                    const line = model.getLineContent(i);
                    if (/^\S/.test(line)) break;
                    const prefix = RESULT_LINE_REGEX.exec(line);
                    if (!prefix || (onHeader && prefix[2] === '  ')) {
                        if (onHeader) continue;
                        return;
                    }
                    const row = Number(prefix[1]);
                    if (!Number.isSafeInteger(row) || !row) {
                        if (onHeader) continue;
                        return;
                    }
                    let column = 1;
                    if (!onHeader) {
                        column = Math.max(1, position.column - prefix[0].length);
                        for (const match of line.matchAll(elision)) {
                            if (match.index >= position.column - 1) break;
                            if (match.index + match[0].length >= position.column) return;
                            column += Number(match[1]) - match[0].length;
                        }
                    }
                    targets.push({ uri, range: new Range(row, column, row, column) });
                    if (!onHeader) break;
                }
                return targets;
            }
        }));
        this._register(features.completionProvider.register(selector, {
            _debugDisplayName: 'searchResult',
            triggerCharacters: ['#'],
            provideCompletionItems(model, position) {
                if (position.lineNumber > directives.length) return;
                const line = model.getLineContent(position.lineNumber);
                const header = model.getValueInRange(new Range(1, 1, directives.length + 1, 1));
                const choices = line.startsWith('# Flags:') ? flags : /^#?$/.test(line) ? directives : [];
                const range = Range.fromPositions(position);
                return { suggestions: choices.filter(label => !header.includes(label)).map(label => ({
                    label, range, kind: CompletionItemKind.Keyword,
                    insertText: (line === '#' && position.column === 2 ? label.slice(1) : label) + ' '
                })) };
            }
        }));
    }
}

registerWorkbenchContribution2('workbench.searchResultFeatures', SearchResultFeatures, WorkbenchPhase.BlockRestore);
