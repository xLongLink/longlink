/* SPDX-License-Identifier: MIT */

import { $, append } from '@vswork/core/browser/dom.js';
import { IconLabel } from '@vswork/ui/base/iconLabel/iconLabel.js';
import { toAction } from '@vswork/core/common/actions.js';
import { CancellationTokenSource } from '@vswork/core/common/cancellation.js';
import { DisposableStore, toDisposable } from '@vswork/core/common/lifecycle.js';
import { basename, dirname } from '@vswork/core/common/resources.js';
import { localize } from '@vswork/core/nls.js';
import { Range } from '@vswork/editor/common/core/range.js';
import { LocationLink } from '@vswork/editor/common/languages.js';
import { ILanguageFeaturesService } from '@vswork/editor/common/services/languageFeatures.js';
import { ITextModelService } from '@vswork/editor/common/services/resolverService.js';
import {
    FileReferences,
    OneReference,
    ReferencesModel
} from '@vswork/editor/contrib/gotoSymbol/browser/referencesModel.js';
import { IClipboardService } from '@vswork/platform/clipboard/common/clipboardService.js';
import { RawContextKey } from '@vswork/platform/contextkey/common/contextkey.js';
import { WorkbenchAsyncDataTree } from '@vswork/platform/list/browser/listService.js';
import { IQuickInputService } from '@vswork/platform/quickinput/common/quickInput.js';
import { IStorageService, StorageScope, StorageTarget } from '@vswork/platform/storage/common/storage.js';

import { ViewPane } from '@/vs/workbench/browser/parts/views/viewPane.js';
import { IEditorService, SIDE_GROUP } from '@/vs/workbench/services/editor/common/editorService.js';
import { Call, DataSource as Calls } from '@/vs/workbench/contrib/callHierarchy/browser/callHierarchyTree.js';
import { CallHierarchyModel } from '@/vs/workbench/contrib/callHierarchy/common/callHierarchy.js';
import { DataSource as Types, Type } from '@/vs/workbench/contrib/typeHierarchy/browser/typeHierarchyTree.js';
import { TypeHierarchyModel } from '@/vs/workbench/contrib/typeHierarchy/common/typeHierarchy.js';
import { adjacent } from '@/vs/workbench/contrib/references/common/results.js';
import { Query, search, SearchKind, titles } from '@/vs/workbench/contrib/references/browser/search.js';

export const active = new RawContextKey<boolean>('reference-list.isActive', false);
export const hasResult = new RawContextKey<boolean>('reference-list.hasResult', false);
export const mode = new RawContextKey<string>('references-view.mode', '');
type Row = FileReferences | OneReference | Call | Type;
type HistoryEntry = Query & { label: string };

function label(row: Row) {
    if (row instanceof FileReferences) return basename(row.uri);
    if (row instanceof OneReference) return row.parent.getPreview(row)?.preview(row.range)?.value ?? row.ariaMessage;
    return row.item.name;
}

function location(row: Exclude<Row, FileReferences>) {
    return row instanceof OneReference ? row : { uri: row.item.uri, range: row.item.selectionRange };
}

export class ReferencesView extends ViewPane {
    static readonly ID = 'references-view.tree';
    private tree!: WorkbenchAsyncDataTree<Row[], Row>;
    private message!: HTMLElement;
    private readonly session = this._register(new DisposableStore());
    private readonly history: HistoryEntry[] = [];
    private readonly dismissed = new WeakSet<Row>();
    private query?: Query;
    private readonly resultKey = hasResult.bindTo(this.contextKeyService);
    private readonly modeKey = mode.bindTo(this.contextKeyService);
    private readonly resolver = this.instantiationService.invokeFunction((a) => a.get(ITextModelService));
    private readonly storage = this.instantiationService.invokeFunction((a) => a.get(IStorageService));
    private readonly calls = new Calls(() =>
        this.query?.kind === 'outgoingCalls' ? 'outgoingCalls' : 'incomingCalls'
    );
    private readonly types = new Types(() => (this.query?.kind === 'supertypes' ? 'supertypes' : 'subtypes'));

    protected override renderBody(parent: HTMLElement) {
        super.renderBody(parent);
        this.message = append(parent, $('div', { role: 'status' }));
        this.message.style.cssText =
            'padding: 6px 16px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;';
        this.tree = this._register(
            this.instantiationService.createInstance(
                WorkbenchAsyncDataTree<Row[], Row>,
                this.id,
                append(parent, $('div')),
                { getHeight: () => 22, getTemplateId: () => 'symbol' },
                [
                    {
                        templateId: 'symbol',
                        renderTemplate: (container) => new IconLabel(container, { supportHighlights: true }),
                        renderElement: ({ element }, _, template: IconLabel) => {
                            if (element instanceof FileReferences) {
                                const count = element.children.filter((child) => !this.dismissed.has(child)).length;
                                template.setLabel(`${label(element)} (${count})`, dirname(element.uri).path, {
                                    title: element.uri.path
                                });
                            } else if (element instanceof OneReference) {
                                const preview = element.parent.getPreview(element)?.preview(element.range);
                                template.setLabel(
                                    label(element),
                                    `${element.range.startLineNumber}:${element.range.startColumn}`,
                                    { matches: preview && [preview.highlight], title: element.ariaMessage }
                                );
                            } else {
                                template.setLabel(element.item.name, element.item.detail, {
                                    title: element.item.uri.path
                                });
                            }
                        },
                        disposeTemplate: (template: IconLabel) => template.dispose()
                    }
                ],
                {
                    hasChildren: (item) => !(item instanceof OneReference),
                    getChildren: async (item) => {
                        if (Array.isArray(item)) return item;
                        if (item instanceof FileReferences) return (await item.resolve(this.resolver)).children;
                        if (item instanceof Call) return this.calls.getChildren(item);
                        if (item instanceof Type) return this.types.getChildren(item);
                        return [];
                    }
                },
                {
                    multipleSelectionSupport: false,
                    expandOnlyOnTwistieClick: true,
                    filter: { filter: (item) => !this.dismissed.has(item) },
                    keyboardNavigationLabelProvider: { getKeyboardNavigationLabel: label },
                    accessibilityProvider: {
                        getWidgetAriaLabel: () => titles.references,
                        getAriaLabel: (item) =>
                            item instanceof FileReferences || item instanceof OneReference
                                ? item.ariaMessage
                                : label(item)
                    }
                }
            )
        );
        this._register(
            this.tree.onDidOpen(({ element, editorOptions, sideBySide }) => {
                if (element instanceof FileReferences) void this.tree.toggleCollapsed(element);
                else if (element)
                    void this.open(element, editorOptions.preserveFocus, sideBySide, editorOptions.pinned);
            })
        );
        this._register(
            this.tree.onContextMenu(({ element, anchor }) => {
                if (!element) return;
                const actions = [
                    toAction({ id: 'copy', label: localize('copy', 'Copy'), run: () => this.copy(element) }),
                    toAction({
                        id: 'copyPath',
                        label: localize('path', 'Copy Path'),
                        run: () => this.copy(element, 'path')
                    }),
                    toAction({
                        id: 'copyAll',
                        label: localize('all', 'Copy All'),
                        run: () => this.copy(element, 'all')
                    }),
                    toAction({ id: 'dismiss', label: localize('dismiss', 'Dismiss'), run: () => this.dismiss(element) })
                ];
                const directions: SearchKind[] =
                    element instanceof Call
                        ? ['incomingCalls', 'outgoingCalls']
                        : element instanceof Type
                          ? ['supertypes', 'subtypes']
                          : [];
                for (const kind of directions) {
                    actions.push(
                        toAction({ id: kind, label: titles[kind], run: () => this.changeDirection(kind, element) })
                    );
                }
                this.contextMenuService.showContextMenu({ getAnchor: () => anchor, getActions: () => actions });
            })
        );
    }

    protected override layoutBody(height: number, width: number) {
        super.layoutBody(height, width);
        this.tree.layout(Math.max(0, height - this.message.offsetHeight), width);
    }

    override focus() {
        this.tree.domFocus();
    }

    private status(message: string, results = false) {
        this.message.textContent = this.message.title = message;
        this.tree.getHTMLElement().style.display = results ? '' : 'none';
        this.resultKey.set(results);
    }

    clear(history = false) {
        this.session.clear();
        this.query = undefined;
        if (history) this.history.length = 0;
        this.modeKey.reset();
        this.status(localize('empty', 'No results.'));
        return this.tree.setInput([]);
    }

    async run(query: Query, locations?: LocationLink[]) {
        this.session.clear();
        const source = new CancellationTokenSource();
        const token = source.token;
        this.session.add(toDisposable(() => source.dispose(true)));
        this.query = query;
        this.modeKey.set(query.kind);
        this.status(localize('searching', 'Searching…'));
        try {
            const ref = await this.resolver.createModelReference(query.uri);
            if (token.isCancellationRequested) return ref.dispose();
            this.session.add(ref);
            const model = ref.object.textEditorModel;
            const features = this.instantiationService.invokeFunction((a) => a.get(ILanguageFeaturesService));
            const result = await search(features, model, query, token, locations);
            if (token.isCancellationRequested) return result?.dispose();
            if (result) this.session.add(result);
            const title = result instanceof ReferencesModel ? result.title : titles[query.kind];
            const word = model.getWordAtPosition(query.position)?.word ?? basename(query.uri);
            const rows =
                result instanceof ReferencesModel
                    ? result.groups
                    : result instanceof CallHierarchyModel
                      ? await this.calls.getChildren(result)
                      : result instanceof TypeHierarchyModel
                        ? await this.types.getChildren(result)
                        : [];
            if (token.isCancellationRequested) return;
            await this.tree.setInput(rows);
            if (token.isCancellationRequested) return;
            this.status(
                rows.length ? `${title}: ${word}` : localize('none', 'No results for {0}.', word),
                rows.length > 0
            );
            if (!rows.length) return;
            const index = this.history.findIndex(
                (item) =>
                    item.kind === query.kind &&
                    item.uri.toString() === query.uri.toString() &&
                    item.position.equals(query.position)
            );
            if (index >= 0) this.history.splice(index, 1);
            this.history.unshift({ ...query, label: `${title}: ${word}` });
            if (rows.length === 1) await this.tree.expand(rows[0]);
            if (token.isCancellationRequested) return;
            const first =
                result instanceof ReferencesModel ? result.nearestReference(query.uri, query.position) : rows[0];
            if (first) await this.select(first);
        } catch (error) {
            if (!token.isCancellationRequested) {
                this.status(localize('failed', 'Search failed.'));
                throw error;
            }
        }
    }

    async pick() {
        const picker = this.instantiationService.invokeFunction((a) => a.get(IQuickInputService));
        const item = await picker.pick(
            this.history.map((entry) => ({
                entry,
                label: entry.label,
                description: `${entry.uri.path}:${entry.position.lineNumber}`
            })),
            { canPickMany: false }
        );
        if (item) await this.run(item.entry);
    }

    refresh() {
        const query = this.query ?? this.history[0];
        if (query) return this.run(query);
        return;
    }

    direction(kind: SearchKind): SearchKind {
        if (kind === 'incomingCalls' && this.storage.getBoolean('references-view.outgoing', StorageScope.WORKSPACE))
            return 'outgoingCalls';
        if (kind === 'subtypes' && this.storage.getBoolean('references-view.super', StorageScope.WORKSPACE))
            return 'supertypes';
        return kind;
    }

    changeDirection(kind: SearchKind, row?: Row) {
        if (!this.query) return;
        const calls = kind === 'incomingCalls' || kind === 'outgoingCalls';
        this.storage.store(
            calls ? 'references-view.outgoing' : 'references-view.super',
            kind === 'outgoingCalls' || kind === 'supertypes',
            StorageScope.WORKSPACE,
            StorageTarget.MACHINE
        );
        return this.run(
            row instanceof Type || row instanceof Call
                ? { kind, uri: row.item.uri, position: Range.getStartPosition(row.item.selectionRange) }
                : { ...this.query, kind }
        );
    }

    private async select(row: Row) {
        if (row instanceof OneReference) await this.tree.expand(row.parent);
        if (!this.tree.hasNode(row)) return;
        this.tree.setSelection([row]);
        this.tree.setFocus([row]);
        this.tree.reveal(row);
    }

    private open(row: Exclude<Row, FileReferences>, preserveFocus = false, beside = false, pinned = false) {
        const { uri, range } = location(row);
        const editors = this.instantiationService.invokeFunction((a) => a.get(IEditorService));
        return editors.openEditor(
            { resource: uri, options: { selection: range, preserveFocus, pinned } },
            beside ? SIDE_GROUP : undefined
        );
    }

    private items(rows = this.tree.getInput() ?? []): Exclude<Row, FileReferences>[] {
        const items: Exclude<Row, FileReferences>[] = [];
        for (const row of rows) {
            if (this.dismissed.has(row)) continue;
            if (row instanceof FileReferences)
                items.push(...row.children.filter((child) => !this.dismissed.has(child)));
            else {
                items.push(row);
                if (!(row instanceof OneReference) && !this.tree.isCollapsed(row)) {
                    const children = this.tree
                        .getNode(row)
                        .children.map((child) => child.element)
                        .filter((item): item is Row => !Array.isArray(item));
                    items.push(...this.items(children));
                }
            }
        }
        return items;
    }

    async move(step: -1 | 1) {
        const row = adjacent<Row>(this.items(), this.tree.getSelection()[0], step);
        if (row && !(row instanceof FileReferences)) {
            await this.select(row);
            await this.open(row);
        }
    }

    dismiss(row = this.tree.getSelection()[0]) {
        if (!row) return;
        this.dismissed.add(row);
        if (row instanceof OneReference) {
            if (row.parent.children.every((child) => this.dismissed.has(child))) this.dismissed.add(row.parent);
            else this.tree.rerender(row.parent);
        }
        this.tree.refilter();
        if (!this.items().length) void this.clear();
    }

    async copy(row = this.tree.getSelection()[0], what: 'path' | 'all' | 'item' = 'item') {
        if (!row && what !== 'all') return;
        const clipboard = this.instantiationService.invokeFunction((a) => a.get(IClipboardService));
        if (what === 'path') {
            const uri = row instanceof FileReferences ? row.uri : location(row).uri;
            return clipboard.writeText(uri.scheme === 'file' ? uri.fsPath : uri.toString(true));
        }
        const rows = what === 'all' ? this.items() : this.items([row]);
        const files = new Set(rows.filter((item) => item instanceof OneReference).map((item) => item.parent));
        await Promise.all([...files].map((file) => file.resolve(this.resolver)));
        await clipboard.writeText(
            rows
                .map((item) => {
                    const { uri, range } = location(item);
                    return `${uri.path}:${range.startLineNumber}:${range.startColumn}: ${label(item)}`;
                })
                .join('\n')
        );
    }
}
