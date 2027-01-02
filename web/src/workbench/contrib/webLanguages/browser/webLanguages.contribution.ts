/* SPDX-License-Identifier: MIT */

import { RunOnceScheduler } from '@/base/common/async.js';
import { onUnexpectedError } from '@/base/common/errors.js';
import { Emitter } from '@/base/common/event.js';
import { Disposable, DisposableMap, DisposableStore, toDisposable } from '@/base/common/lifecycle.js';
import { URI } from '@/base/common/uri.js';
import { emmet, isRecord, lsp } from '@/base/common/webLanguages.js';
import { localize2 } from '@/nls.js';
import { ICodeEditorService } from '@/editor/browser/services/codeEditorService.js';
import { Range } from '@/editor/common/core/range.js';
import { EditorContextKeys } from '@/editor/common/editorContextKeys.js';
import { CompletionItemKind } from '@/editor/common/languages.js';
import { ITextModel, shouldSynchronizeModel } from '@/editor/common/model.js';
import { isCompletionsEnabledWithTextResourceConfig } from '@/editor/common/services/completionsEnablement.js';
import { workspaceResource } from '@/editor/common/services/editorWorker.js';
import { ILanguageFeaturesService } from '@/editor/common/services/languageFeatures.js';
import { IModelService } from '@/editor/common/services/model.js';
import { ITextResourceConfigurationService } from '@/editor/common/services/textResourceConfiguration.js';
import { Action2, registerAction2 } from '@/platform/actions/common/actions.js';
import { CommandsRegistry, ICommandService } from '@/platform/commands/common/commands.js';
import { IConfigurationService } from '@/platform/configuration/common/configuration.js';
import { Extensions as ConfigExtensions, IConfigurationRegistry } from '@/platform/configuration/common/configurationRegistry.js';
import { ContextKeyExpr } from '@/platform/contextkey/common/contextkey.js';
import { ServicesAccessor } from '@/platform/instantiation/common/instantiation.js';
import { Extensions, IJSONContributionRegistry } from '@/platform/jsonschemas/common/jsonContributionRegistry.js';
import { IMarkerService, MarkerSeverity } from '@/platform/markers/common/markers.js';
import { Registry } from '@/platform/registry/common/platform.js';
import { IWorkspaceContextService } from '@/platform/workspace/common/workspace.js';
import { registerWorkbenchContribution2, WorkbenchPhase } from '@/workbench/common/contributions.js';
import { IBrowserWorkbenchEnvironmentService, usesBuiltinWorkspace } from '@/workbench/services/environment/browser/environmentService.js';
import { abbreviation, completion, document, languages, markdown, markup, position, range, stylesheets, symbol, textEdit } from '@/workbench/contrib/webLanguages/browser/documents.js';
import { documents, isCompletion } from '@/workbench/contrib/webLanguages/browser/sync.js';
import { registerPackageJson } from '@/workbench/contrib/webLanguages/browser/packageJson.js';

class WebLanguages extends Disposable {
    constructor(
        @IBrowserWorkbenchEnvironmentService environment: IBrowserWorkbenchEnvironmentService,
        @ILanguageFeaturesService features: ILanguageFeaturesService,
        @IModelService models: IModelService,
        @IMarkerService markers: IMarkerService,
        @IConfigurationService configuration: IConfigurationService,
        @ITextResourceConfigurationService textConfiguration: ITextResourceConfigurationService,
        @IWorkspaceContextService workspace: IWorkspaceContextService
    ) {
        super();
        if (!usesBuiltinWorkspace(environment.options)) return;
        this._register(registerPackageJson(features, configuration, environment.options?.workspacePackages));

        const schemas = Registry.as<IJSONContributionRegistry>(Extensions.JSONContribution);
        if (!environment.options?.workspaceLanguages) return;
        const remote = documents(environment.options.workspaceLanguages, schemas);
        const subscriptions = this._register(new DisposableMap<ITextModel, DisposableStore>());
        const schemaChanges = this._register(new Emitter<void>());
        const watch = (model: ITextModel) => {
            subscriptions.deleteAndDispose(model);
            const supported = languages.includes(model.getLanguageId());
            if (!shouldSynchronizeModel(model) || (!supported && !workspaceResource(model.uri))) return;
            const store = new DisposableStore();
            subscriptions.set(model, store);
            remote.watch(model, store);
            if (!supported) return;
            const owner = 'webLanguages';
            const validate = async () => {
                if (model.isTooLargeForTokenization()) {
                    markers.remove(owner, [model.uri]);
                    return;
                }
                const diagnostics = await remote.list(model, { action: 'validate' }, lsp.Diagnostic.is);
                if (store.isDisposed) return;
                markers.changeOne(owner, model.uri, diagnostics.map(d => ({
                    ...range(d.range), message: typeof d.message === 'string' ? d.message : d.message.value,
                    source: d.source ?? model.getLanguageId(),
                    severity: d.severity === 2 ? MarkerSeverity.Warning : d.severity === 3 ? MarkerSeverity.Info
                        : d.severity === 4 ? MarkerSeverity.Hint : MarkerSeverity.Error
                })));
            };
            const scheduler = store.add(new RunOnceScheduler(() => validate().catch(onUnexpectedError), 300));
            store.add(model.onDidChangeContent(() => scheduler.schedule()));
            if (model.getLanguageId() === 'json' || model.getLanguageId() === 'jsonc') {
                store.add(schemaChanges.event(() => scheduler.schedule()));
            }
            store.add(toDisposable(() => markers.remove(owner, [model.uri])));
            scheduler.schedule();
        };
        const refreshSchemas = (uri?: string) => {
            remote.resetSchemas(uri);
            schemaChanges.fire();
        };
        this._register(schemas.onDidChangeSchemaAssociations(() => refreshSchemas()));
        this._register(schemas.onDidChangeSchema(refreshSchemas));
        this._register(models.onModelAdded(watch));
        this._register(models.onModelRemoved(model => subscriptions.deleteAndDispose(model)));
        this._register(models.onModelLanguageChanged(({ model }) => watch(model)));
        models.getModels().forEach(watch);

        this._register(registerAction2(class extends Action2 {
            constructor() {
                super({
                    id: 'json.sort', title: localize2('json.sort', 'Sort Document'), category: localize2('json', 'JSON'), f1: true,
                    precondition: ContextKeyExpr.and(EditorContextKeys.writable, ContextKeyExpr.or(
                        EditorContextKeys.languageId.isEqualTo('json'), EditorContextKeys.languageId.isEqualTo('jsonc')
                    ))
                });
            }

            async run(accessor: ServicesAccessor) {
                const editor = accessor.get(ICodeEditorService).getFocusedCodeEditor();
                if (!editor?.hasModel()) return;
                const model = editor.getModel();
                if (!['json', 'jsonc'].includes(model.getLanguageId())) return;
                const edits = await remote.list(model, { action: 'sort', options: { ...model.getFormattingOptions() } }, lsp.TextEdit.is);
                if (!edits.length || editor.getModel() !== model) return;
                editor.pushUndoStop();
                editor.executeEdits('json.sort', edits.map(textEdit));
                editor.pushUndoStop();
            }
        }));

        this._register(features.completionProvider.register('*', {
            _debugDisplayName: 'wordbasedCompletions',
            async provideCompletionItems(model, cursor, _context, token) {
                if (!workspaceResource(model.uri)) return;
                const mode = textConfiguration.getValue<string>(model.uri, cursor, 'editor.wordBasedSuggestions');
                if (mode === 'offWithInlineSuggestions' && features.inlineCompletionsProvider.has(model) &&
                    isCompletionsEnabledWithTextResourceConfig(textConfiguration, model.uri, model.getLanguageId())) return;
                const word = model.getWordAtPosition(cursor);
                const words = await remote.words(model, mode, word?.word, token);
                if (!words || token.isCancellationRequested) return;
                const replace = word ? new Range(cursor.lineNumber, word.startColumn, cursor.lineNumber, word.endColumn) : Range.fromPositions(cursor);
                const insert = replace.setEndPosition(cursor.lineNumber, cursor.column);
                return { suggestions: Array.from(words, label => ({
                    kind: CompletionItemKind.Text, label, insertText: label, range: { insert, replace }
                })) };
            }
        }));
        this._register(features.completionProvider.register(languages, {
            _debugDisplayName: 'Web Languages',
            triggerCharacters: ['<', '/', ' ', ':', '"', '=', '.', '#', '$', '@'],
            async provideCompletionItems(model, cursor, _context, token) {
                const list = await remote.query(model, { action: 'complete', position: position(cursor) });
                if (token.isCancellationRequested || !isRecord(list) || !Array.isArray(list.items) || !list.items.every(isCompletion)) return;
                const word = model.getWordUntilPosition(cursor);
                const fallback = new Range(cursor.lineNumber, word.startColumn, cursor.lineNumber, cursor.column);
                return { suggestions: list.items.map(item => completion(item, fallback)), incomplete: list.isIncomplete === true };
            }
        }));
        this._register(features.hoverProvider.register(languages, {
            async provideHover(model, cursor) {
                const hover = await remote.query(model, { action: 'hover', position: position(cursor) });
                if (!lsp.Hover.is(hover)) return;
                const contents = Array.isArray(hover.contents) ? hover.contents : [hover.contents];
                return { range: hover.range && range(hover.range), contents: contents.map(markdown) };
            }
        }));
        this._register(features.documentSymbolProvider.register(languages, {
            provideDocumentSymbols: async model => (await remote.list(model, { action: 'symbols' }, lsp.DocumentSymbol.is)).map(symbol)
        }));
        this._register(features.definitionProvider.register(languages, {
            async provideDefinition(model, cursor) {
                const items = await remote.list(model, { action: 'definition', position: position(cursor) }, lsp.Location.is);
                return items.map(item => ({ uri: URI.parse(item.uri), range: range(item.range) }));
            }
        }));
        this._register(features.referenceProvider.register(stylesheets, {
            async provideReferences(model, cursor, context) {
                const refs = await remote.list(model, {
                    action: 'references', position: position(cursor), options: { includeDeclaration: context.includeDeclaration }
                }, lsp.Location.is);
                return refs.map(ref => ({ uri: URI.parse(ref.uri), range: range(ref.range) }));
            }
        }));
        this._register(features.renameProvider.register([...markup, ...stylesheets], {
            async provideRenameEdits(model, cursor, name) {
                const changes = await remote.list(model, { action: 'rename', position: position(cursor), name }, lsp.TextEdit.is);
                if (!changes?.length) return;
                return { edits: changes.map(edit => ({
                    resource: model.uri, versionId: model.getVersionId(), textEdit: textEdit(edit)
                })) };
            }
        }));
        this._register(features.colorProvider.register(languages, {
            async provideDocumentColors(model) {
                const colors = await remote.list(model, { action: 'colors' }, lsp.ColorInformation.is);
                return colors.map(item => ({ color: item.color, range: range(item.range) }));
            },
            async provideColorPresentations(model, info) {
                const span = Range.lift(info.range);
                const items = await remote.list(model, {
                    action: 'presentations', color: { ...info.color },
                    range: { start: position(span.getStartPosition()), end: position(span.getEndPosition()) }
                }, lsp.ColorPresentation.is);
                return items.map(item => ({
                    label: item.label, textEdit: item.textEdit && textEdit(item.textEdit),
                    additionalTextEdits: item.additionalTextEdits?.map(textEdit)
                }));
            }
        }));
        this._register(features.linkedEditingRangeProvider.register(markup, {
            async provideLinkedEditingRanges(model, cursor) {
                const linked = await remote.list(model, { action: 'linked', position: position(cursor) }, lsp.Range.is);
                return linked.length ? { ranges: linked.map(range) } : undefined;
            }
        }));
        this._register(features.linkProvider.register(languages, {
            async provideLinks(model) {
                const folder = workspace.getWorkspaceFolder(model.uri);
                const links = await remote.list(model, { action: 'links', folder: folder?.uri.toString() }, lsp.DocumentLink.is);
                return { links: links.flatMap(item => item.target && !/^(command|javascript|data):/i.test(item.target)
                    ? [{ range: range(item.range), url: item.target }] : []) };
            }
        }));
        this._register(features.documentRangeFormattingEditProvider.register(languages, {
            displayName: 'Web Languages',
            async provideDocumentRangeFormattingEdits(model, span, options) {
                const target = { start: position(span.getStartPosition()), end: position(span.getEndPosition()) };
                const edits = await remote.list(model, { action: 'format', range: target, options: { ...options } }, lsp.TextEdit.is);
                return edits.map(textEdit);
            }
        }));
        this._register(features.foldingRangeProvider.register(languages, {
            async provideFoldingRanges(model) {
                const ranges = await remote.list(model, { action: 'folding' }, lsp.FoldingRange.is);
                return ranges.map(item => ({ start: item.startLine + 1, end: item.endLine + 1 }));
            }
        }));

        Registry.as<IConfigurationRegistry>(ConfigExtensions.Configuration).registerConfiguration({
            id: 'emmet', title: 'Emmet', properties: {
                'emmet.triggerExpansionOnTab': { type: 'boolean', default: false },
                'emmet.variables': { type: 'object', default: {} },
                'emmet.preferences': { type: 'object', default: {} },
                'emmet.syntaxProfiles': { type: 'object', default: {} },
                'emmet.includeLanguages': { type: 'object', default: {}, additionalProperties: { type: 'string' } },
                'emmet.excludeLanguages': { type: 'array', items: { type: 'string' }, default: ['markdown'] },
                'emmet.showExpandedAbbreviation': { type: 'string', enum: ['always', 'never', 'inMarkupAndStylesheetFilesOnly'], default: 'always' }
            }
        });
        async function emmetContext(model: ITextModel, cursor: { lineNumber: number; column: number }) {
            const config = configuration.getValue<emmet.VSCodeEmmetConfig & { includeLanguages: Record<string, string> }>('emmet', { resource: model.uri });
            const language = model.getLanguageId();
            let syntax = emmet.getEmmetMode(config.includeLanguages[language] ?? language, config.excludeLanguages);
            if (!syntax) return;
            const at = position(cursor);
            if (markup.includes(language)) {
                const embedded = await remote.query(model, { action: 'languageAt', position: at });
                if (embedded === 'css') syntax = 'css';
                else if (embedded !== 'html') return;
            }
            return { doc: document(model), syntax, config, at };
        }
        this._register(features.completionProvider.register(['html', 'css', 'scss', 'less', '*'], {
            _debugDisplayName: 'Emmet',
            triggerCharacters: ['!', '.', '#', '>', '+', '*'],
            async provideCompletionItems(model, cursor) {
                const context = await emmetContext(model, cursor);
                if (!context || context.config.showExpandedAbbreviation === 'never') return;
                const { doc, syntax, at, config } = context;
                const list = emmet.doComplete(doc, at, syntax, config);
                return list && { suggestions: list.items.map(item => completion(item, Range.fromPositions(cursor))) };
            }
        }));
        this._register(CommandsRegistry.registerCommand('emmet.expandAbbreviation', async accessor => {
            const editor = accessor.get(ICodeEditorService).getFocusedCodeEditor();
            const commands = accessor.get(ICommandService);
            if (!editor?.hasModel()) return;
            const model = editor.getModel();
            const edits = [];
            for (const selection of editor.getSelections()) {
                const cursor = selection.getPosition();
                const context = await emmetContext(model, cursor);
                if (editor.getModel() !== model) return;
                const edit = context && selection.isEmpty() && abbreviation(context.doc, context.at, context.syntax, context.config);
                if (!edit) {
                    void commands.executeCommand('tab');
                    return;
                }
                const indent = model.getLineContent(cursor.lineNumber).match(/^\s*/)?.[0] ?? '';
                const text = edit.text.split('\n').map((line, i) => model.normalizeIndentation(i ? indent + line : line)).join(model.getEOL());
                edits.push({ range: edit.range, text });
            }
            editor.pushUndoStop();
            editor.executeEdits('emmet', edits);
            editor.pushUndoStop();
        }));
    }
}

registerWorkbenchContribution2('workbench.webLanguages', WebLanguages, WorkbenchPhase.BlockRestore);
