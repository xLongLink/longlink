/* SPDX-License-Identifier: MIT */

import { RunOnceScheduler } from '@vswork/core/common/async.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Disposable, DisposableMap, DisposableStore, toDisposable } from '@vswork/core/common/lifecycle.js';
import { URI } from '@vswork/core/common/uri.js';
import { emmet, getDocumentContext, jsonService } from '@vswork/core/common/webLanguages.js';
import { localize2 } from '@vswork/core/nls.js';
import { ICodeEditorService } from '@vswork/editor/browser/services/codeEditorService.js';
import { Range } from '@vswork/editor/common/core/range.js';
import { EditorContextKeys } from '@vswork/editor/common/editorContextKeys.js';
import { ITextModel, shouldSynchronizeModel } from '@vswork/editor/common/model.js';
import { ILanguageFeaturesService } from '@vswork/editor/common/services/languageFeatures.js';
import { IModelService } from '@vswork/editor/common/services/model.js';
import { Action2, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { CommandsRegistry, ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { Extensions as ConfigExtensions, IConfigurationRegistry } from '@vswork/platform/configuration/common/configurationRegistry.js';
import { ContextKeyExpr } from '@vswork/platform/contextkey/common/contextkey.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { Extensions, IJSONContributionRegistry } from '@vswork/platform/jsonschemas/common/jsonContributionRegistry.js';
import { IMarkerService, MarkerSeverity } from '@vswork/platform/markers/common/markers.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';
import { IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';
import { registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';
import { IBrowserWorkbenchEnvironmentService, usesBuiltinWorkspace } from '../../../services/environment/browser/environmentService.js';
import { abbreviation, completion, createDocuments, document, languages, markdown, markup, position, range, stylesheets, symbol, textEdit } from './documents.js';
import { registerPackageJson } from './packageJson.js';

class WebLanguages extends Disposable {
    constructor(
        @IBrowserWorkbenchEnvironmentService environment: IBrowserWorkbenchEnvironmentService,
        @ILanguageFeaturesService features: ILanguageFeaturesService,
        @IModelService models: IModelService,
        @IMarkerService markers: IMarkerService,
        @IConfigurationService configuration: IConfigurationService,
        @IFileService files: IFileService,
        @IWorkspaceContextService workspace: IWorkspaceContextService
    ) {
        super();
        if (!usesBuiltinWorkspace(environment.options)) return;
        this._register(registerPackageJson(features, configuration, files));

        const schemas = Registry.as<IJSONContributionRegistry>(Extensions.JSONContribution);
        const json = jsonService({
            async schemaRequestService(uri) {
                const content = schemas.getSchemaContent(uri);
                if (content === undefined) throw new Error(`Unknown workspace schema: ${uri}`);
                return content;
            }
        });
        const get = createDocuments(json);
        const subscriptions = this._register(new DisposableMap<ITextModel, DisposableStore>());
        const watch = (model: ITextModel) => {
            subscriptions.deleteAndDispose(model);
            if (!shouldSynchronizeModel(model) || !languages.includes(model.getLanguageId())) return;
            const store = new DisposableStore();
            subscriptions.set(model, store);
            const owner = 'webLanguages';
            const validate = async () => {
                if (model.isTooLargeForTokenization()) {
                    markers.remove(owner, [model.uri]);
                    return;
                }
                const parsed = get(model);
                const diagnostics = await parsed.validate();
                if (store.isDisposed || parsed.doc.version !== model.getVersionId()) return;
                markers.changeOne(owner, model.uri, diagnostics.map(d => ({
                    ...range(d.range), message: typeof d.message === 'string' ? d.message : d.message.value,
                    source: d.source ?? parsed.doc.languageId,
                    severity: d.severity === 2 ? MarkerSeverity.Warning : d.severity === 3 ? MarkerSeverity.Info
                        : d.severity === 4 ? MarkerSeverity.Hint : MarkerSeverity.Error
                })));
            };
            const scheduler = store.add(new RunOnceScheduler(() => validate().catch(onUnexpectedError), 300));
            store.add(model.onDidChangeContent(() => scheduler.schedule()));
            store.add(toDisposable(() => markers.remove(owner, [model.uri])));
            scheduler.schedule();
        };
        const configure = () => {
            json.configure({
                validate: true,
                schemas: Object.entries(schemas.getSchemaAssociations()).map(([uri, fileMatch]) => ({ uri, fileMatch }))
            });
        };
        const refreshSchemas = () => {
            configure();
            for (const model of models.getModels()) {
                if (model.getLanguageId() === 'json' || model.getLanguageId() === 'jsonc') watch(model);
            }
        };
        configure();
        this._register(schemas.onDidChangeSchemaAssociations(refreshSchemas));
        this._register(schemas.onDidChangeSchema(uri => {
            if (json.resetSchema(uri)) refreshSchemas();
        }));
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

            run(accessor: ServicesAccessor) {
                const editor = accessor.get(ICodeEditorService).getFocusedCodeEditor();
                if (!editor?.hasModel()) return;
                const model = editor.getModel();
                if (!['json', 'jsonc'].includes(model.getLanguageId())) return;
                const edits = json.sort(get(model).doc, { ...model.getFormattingOptions() }).map(textEdit);
                if (!edits.length) return;
                editor.pushUndoStop();
                editor.executeEdits('json.sort', edits);
                editor.pushUndoStop();
            }
        }));

        this._register(features.completionProvider.register(languages, {
            _debugDisplayName: 'Web Languages',
            triggerCharacters: ['<', '/', ' ', ':', '"', '=', '.', '#', '$', '@'],
            async provideCompletionItems(model, cursor, _context, token) {
                const list = await get(model).complete(position(cursor));
                if (!list || token.isCancellationRequested) return;
                const word = model.getWordUntilPosition(cursor);
                const fallback = new Range(cursor.lineNumber, word.startColumn, cursor.lineNumber, cursor.column);
                return { suggestions: list.items.map(item => completion(item, fallback)), incomplete: list.isIncomplete };
            }
        }));
        this._register(features.hoverProvider.register(languages, {
            async provideHover(model, cursor) {
                const hover = await get(model).hover(position(cursor));
                if (!hover) return;
                const contents = Array.isArray(hover.contents) ? hover.contents : [hover.contents];
                return { range: hover.range && range(hover.range), contents: contents.map(markdown) };
            }
        }));
        this._register(features.documentSymbolProvider.register(languages, {
            provideDocumentSymbols: model => get(model).symbols().map(symbol)
        }));
        this._register(features.definitionProvider.register(languages, {
            provideDefinition: (model, cursor) => get(model).definition(position(cursor))
        }));
        this._register(features.referenceProvider.register(stylesheets, {
            provideReferences(model, cursor, context) {
                const parsed = get(model);
                if (!('references' in parsed) || !parsed.references) return;
                const at = position(cursor);
                const declaration = context.includeDeclaration ? undefined : parsed.definition(at)[0];
                return parsed.references(at).map(ref => ({ uri: URI.parse(ref.uri), range: range(ref.range) }))
                    .filter(ref => !declaration?.range.containsRange(ref.range));
            }
        }));
        this._register(features.renameProvider.register([...markup, ...stylesheets], {
            provideRenameEdits(model, cursor, name) {
                const parsed = get(model);
                if (!('rename' in parsed)) return;
                const changes = parsed.rename?.(position(cursor), name)?.changes?.[parsed.doc.uri];
                if (!changes?.length) return;
                return { edits: changes.map(edit => ({
                    resource: model.uri, versionId: parsed.doc.version, textEdit: textEdit(edit)
                })) };
            }
        }));
        this._register(features.colorProvider.register(languages, {
            async provideDocumentColors(model) {
                const colors = await get(model).colors();
                return colors.map(item => ({ color: item.color, range: range(item.range) }));
            },
            provideColorPresentations(model, info) {
                const span = Range.lift(info.range);
                const items = get(model).presentations(info.color, {
                    start: position(span.getStartPosition()), end: position(span.getEndPosition())
                });
                return items.map(item => ({
                    label: item.label, textEdit: item.textEdit && textEdit(item.textEdit),
                    additionalTextEdits: item.additionalTextEdits?.map(textEdit)
                }));
            }
        }));
        this._register(features.linkedEditingRangeProvider.register(markup, {
            provideLinkedEditingRanges(model, cursor) {
                const parsed = get(model);
                const linked = 'linked' in parsed && parsed.linked?.(position(cursor));
                return linked ? { ranges: linked.map(range) } : undefined;
            }
        }));
        this._register(features.linkProvider.register(languages, {
            async provideLinks(model) {
                const folder = workspace.getWorkspaceFolder(model.uri);
                const context = getDocumentContext(model.uri.toString(), folder ? [{ name: folder.name, uri: folder.uri.toString() }] : []);
                const links = await get(model).links(context);
                return { links: links.flatMap(item => item.target && !/^(command|javascript|data):/i.test(item.target)
                    ? [{ range: range(item.range), url: item.target }] : []) };
            }
        }));
        this._register(features.documentRangeFormattingEditProvider.register(languages, {
            displayName: 'Web Languages',
            provideDocumentRangeFormattingEdits(model, span, options) {
                const { doc, service } = get(model);
                const target = { start: position(span.getStartPosition()), end: position(span.getEndPosition()) };
                return service.format(doc, target, { ...options }).map(textEdit);
            }
        }));
        this._register(features.foldingRangeProvider.register(languages, {
            provideFoldingRanges(model) {
                const { doc, service } = get(model);
                return service.getFoldingRanges(doc).map(item => ({ start: item.startLine + 1, end: item.endLine + 1 }));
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
        function emmetContext(model: ITextModel, cursor: { lineNumber: number; column: number }) {
            const config = configuration.getValue<emmet.VSCodeEmmetConfig & { includeLanguages: Record<string, string> }>('emmet', { resource: model.uri });
            const language = model.getLanguageId();
            let syntax = emmet.getEmmetMode(config.includeLanguages[language] ?? language, config.excludeLanguages);
            if (!syntax) return;
            const parsed = languages.includes(language) ? get(model) : undefined;
            const at = position(cursor);
            if (parsed && 'languageAt' in parsed && parsed.languageAt) {
                const embedded = parsed.languageAt(at);
                if (embedded === 'css') syntax = 'css';
                else if (embedded !== 'html') return;
            }
            return { doc: parsed?.doc ?? document(model), syntax, config, at };
        }
        this._register(features.completionProvider.register(['html', 'css', 'scss', 'less', '*'], {
            _debugDisplayName: 'Emmet',
            triggerCharacters: ['!', '.', '#', '>', '+', '*'],
            provideCompletionItems(model, cursor) {
                const context = emmetContext(model, cursor);
                if (!context || context.config.showExpandedAbbreviation === 'never') return;
                const { doc, syntax, at, config } = context;
                const list = emmet.doComplete(doc, at, syntax, config);
                return list && { suggestions: list.items.map(item => completion(item, Range.fromPositions(cursor))) };
            }
        }));
        this._register(CommandsRegistry.registerCommand('emmet.expandAbbreviation', accessor => {
            const editor = accessor.get(ICodeEditorService).getFocusedCodeEditor();
            if (!editor?.hasModel()) return;
            const model = editor.getModel();
            const edits = [];
            for (const selection of editor.getSelections()) {
                const cursor = selection.getPosition();
                const context = emmetContext(model, cursor);
                const edit = context && selection.isEmpty() && abbreviation(context.doc, context.at, context.syntax, context.config);
                if (!edit) {
                    void accessor.get(ICommandService).executeCommand('tab');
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
