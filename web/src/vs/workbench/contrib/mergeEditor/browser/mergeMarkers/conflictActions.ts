/* SPDX-License-Identifier: MIT */

import '@/vs/workbench/contrib/mergeEditor/browser/mergeMarkers/conflicts.css';
import { RunOnceScheduler } from '@vswork/core/common/async.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { CancellationError, onUnexpectedError } from '@vswork/core/common/errors.js';
import { Disposable, MutableDisposable, toDisposable } from '@vswork/core/common/lifecycle.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize } from '@vswork/core/nls.js';
import { ICodeEditor } from '@vswork/editor/browser/editorBrowser.js';
import { EditorAction, EditorContributionInstantiation, registerEditorAction, registerEditorContribution } from '@vswork/editor/browser/editorExtensions.js';
import { EditorOption } from '@vswork/editor/common/config/editorOptions.js';
import { Range } from '@vswork/editor/common/core/range.js';
import { IModelDeltaDecoration, ITextModel } from '@vswork/editor/common/model.js';
import { ILanguageFeaturesService } from '@vswork/editor/common/services/languageFeatures.js';
import { IModelService } from '@vswork/editor/common/services/model.js';
import { ITextModelService } from '@vswork/editor/common/services/resolverService.js';
import { MenuId } from '@vswork/platform/actions/common/actions.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { Extensions, IConfigurationRegistry } from '@vswork/platform/configuration/common/configurationRegistry.js';
import { ContextKeyExpr, IContextKeyService, RawContextKey } from '@vswork/platform/contextkey/common/contextkey.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';

import { registerWorkbenchContribution2, WorkbenchPhase } from '@/vs/workbench/common/contributions.js';
import { GroupDirection, IEditorGroupsService } from '@/vs/workbench/services/editor/common/editorGroupsService.js';
import { IEditorService } from '@/vs/workbench/services/editor/common/editorService.js';
import { IBrowserWorkbenchEnvironmentService } from '@/vs/workbench/services/environment/browser/environmentService.js';
import { Conflict, resolveConflict } from '@/vs/workbench/contrib/mergeEditor/browser/mergeMarkers/conflicts.js';

Registry.as<IConfigurationRegistry>(Extensions.Configuration).registerConfiguration({
    id: 'merge-conflict',
    title: localize('conflict', 'Merge Conflict'),
    properties: {
        'merge-conflict.codeLens.enabled': { type: 'boolean', default: true },
        'merge-conflict.decorators.enabled': { type: 'boolean', default: true },
        'merge-conflict.autoNavigateNextConflict.enabled': { type: 'boolean', default: false },
        'merge-conflict.diffViewPosition': { type: 'string', enum: ['Current', 'Beside', 'Below'], default: 'Current' }
    }
});

const cache = new WeakMap<ITextModel, { version: number; conflicts: Promise<Conflict[]> }>();
async function scan(model: ITextModel, environment: IBrowserWorkbenchEnvironmentService): Promise<Conflict[]> {
    const connect = environment.options?.workspaceLanguages;
    if (!connect || model.isTooLargeForTokenization()) return [];
    const version = model.getVersionId();
    const cached = cache.get(model);
    if (cached?.version === version) return await cached.conflicts;
    if (!model.findMatches('<<<<<<<', false, false, true, null, false, 1).length) {
        cache.set(model, { version, conflicts: Promise.resolve([]) });
        return [];
    }
    const socket = connect();
    const markers = model.findMatches('^[<>=|]{7,}(?=\\s|$)', false, true, true, null, false, 300000)
        .map(({ range }) => ({ line: range.startLineNumber, text: model.getValueInRange(range) }));
    const conflicts = socket.send({ op: 'conflicts', markers }).then(reply => {
        if (model.isDisposed() || model.getVersionId() !== version || connect() !== socket) throw new CancellationError();
        if (!('conflicts' in reply)) throw new Error('Invalid merge analysis.');
        let last = 0;
        for (const { start, base, separator, end } of reply.conflicts) {
            if (start <= last || start >= separator || separator >= end || end > model.getLineCount() ||
                (base !== undefined && (base <= start || base >= separator))) throw new Error('Invalid merge range.');
            last = end;
        }
        return reply.conflicts;
    });
    cache.set(model, { version, conflicts });
    try {
        return await conflicts;
    } catch (error) {
        if (cache.get(model)?.conflicts === conflicts) cache.delete(model);
        throw error;
    }
}

const count = new RawContextKey<number>('mergeConflictsCount', 0);
class ConflictDecorations extends Disposable {
    constructor(editor: ICodeEditor, @IConfigurationService config: IConfigurationService, @IContextKeyService context: IContextKeyService,
        @IBrowserWorkbenchEnvironmentService environment: IBrowserWorkbenchEnvironmentService) {
        super();
        const active = count.bindTo(context);
        const decorations = editor.createDecorationsCollection();
        this._register(toDisposable(() => {
            active.reset();
            decorations.clear();
        }));
        const render = async () => {
            const model = editor.getModel();
            const conflicts = model ? await scan(model, environment) : [];
            if (this._store.isDisposed || editor.getModel() !== model) return;
            active.set(conflicts.length);
            const items: IModelDeltaDecoration[] = [];
            function highlight(start: number, end: number, className: string) {
                if (end >= start) items.push({
                    range: new Range(start, 1, end, 1),
                    options: { description: 'merge-conflict', isWholeLine: true, className }
                });
            }
            if (config.getValue('merge-conflict.decorators.enabled')) {
                for (const { start, base, separator, end } of conflicts) {
                    highlight(start, start, 'merge-current-header');
                    highlight(start + 1, (base ?? separator) - 1, 'merge-current-content');
                    if (base) {
                        highlight(base, base, 'merge-base-header');
                        highlight(base + 1, separator - 1, 'merge-base-content');
                    }
                    highlight(separator + 1, end - 1, 'merge-incoming-content');
                    highlight(end, end, 'merge-incoming-header');
                }
            }
            decorations.set(items);
        };
        const update = () => render().catch(onUnexpectedError);
        const refresh = this._register(new RunOnceScheduler(update, 200));
        this._register(editor.onDidChangeModelContent(() => refresh.schedule()));
        this._register(editor.onDidChangeModel(update));
        this._register(config.onDidChangeConfiguration(e => {
            if (e.affectsConfiguration('merge-conflict.decorators.enabled')) update();
        }));
        update();
    }
}
registerEditorContribution('workbench.conflictDecorations', ConflictDecorations, EditorContributionInstantiation.AfterFirstRender);

const actions = {
    'accept.current': localize('current', 'Accept Current Change'),
    'accept.incoming': localize('incoming', 'Accept Incoming Change'),
    'accept.both': localize('both', 'Accept Both Changes'),
    compare: localize('compare', 'Compare Changes'),
    'accept.selection': localize('selection', 'Accept Selection'),
    'accept.all-current': localize('allCurrent', 'Accept All Current Changes'),
    'accept.all-incoming': localize('allIncoming', 'Accept All Incoming Changes'),
    'accept.all-both': localize('allBoth', 'Accept All Both Changes'),
    next: localize('next', 'Next Conflict'),
    previous: localize('previous', 'Previous Conflict')
};

function content(model: ITextModel, conflict: Conflict, side: 'current' | 'incoming' | 'both') {
    return resolveConflict(conflict, side, (start, end) => model.getValueInRange(new Range(start, 1, end, 1)));
}

class ConflictFeatures extends Disposable {
    constructor(
        @ILanguageFeaturesService features: ILanguageFeaturesService,
        @IConfigurationService config: IConfigurationService,
        @ITextModelService resolver: ITextModelService,
        @IModelService models: IModelService,
        @IBrowserWorkbenchEnvironmentService environment: IBrowserWorkbenchEnvironmentService
    ) {
        super();
        const lenses = this._register(new MutableDisposable());
        const registerLenses = () => features.codeLensProvider.register('*', {
            async provideCodeLenses(model) {
                return { lenses: (await scan(model, environment)).flatMap(({ start }) =>
                    (['accept.current', 'accept.incoming', 'accept.both', 'compare'] as const).map(action => ({
                        range: new Range(start, 1, start, 1),
                        command: { id: 'merge-conflict.' + action, title: actions[action],
                            arguments: [{ line: start, version: model.getVersionId(), uri: model.uri.toString() }] }
                    }))
                ) };
            }
        });
        const refreshLenses = () => {
            lenses.value = config.getValue('merge-conflict.codeLens.enabled') ? registerLenses() : undefined;
        };
        refreshLenses();
        this._register(config.onDidChangeConfiguration(e => {
            if (e.affectsConfiguration('merge-conflict.codeLens.enabled')) refreshLenses();
        }));
        this._register(resolver.registerTextModelContentProvider('merge-conflict', {
            async provideTextContent(resource) {
                const source = models.getModel(URI.parse(resource.query));
                if (!source) return null;
                const [version, start, side] = resource.fragment.split(':');
                if (source.getVersionId() !== Number(version) || (side !== 'current' && side !== 'incoming')) return null;
                const conflict = (await scan(source, environment)).find(c => c.start === Number(start));
                if (!conflict) return null;
                return models.createModel(content(source, conflict, side), null, resource);
            }
        }));
    }
}
registerWorkbenchContribution2('workbench.conflictFeatures', ConflictFeatures, WorkbenchPhase.BlockRestore);

for (const [action, label] of Object.entries(actions)) {
    registerEditorAction(class extends EditorAction {
        constructor() {
            super({
                id: 'merge-conflict.' + action, label, alias: label,
                precondition: ContextKeyExpr.and(ContextKeyExpr.has(count.key), ContextKeyExpr.not('isMergeEditor')),
                menuOpts: [
                    { menuId: MenuId.CommandPalette, group: '', order: 1, title: label },
                    ...(action === 'next' || action === 'previous' ? [{
                        menuId: MenuId.EditorTitle, group: 'navigation', title: label,
                        order: action === 'previous' ? 1 : 2,
                        icon: action === 'previous' ? Codicon.arrowUp : Codicon.arrowDown
                    }] : [])
                ]
            });
        }
        async run(accessor: ServicesAccessor, editor: ICodeEditor, args: { line?: number; version?: number; uri?: string }) {
            const model = editor.getModel();
            const line = args.line ?? editor.getPosition()?.lineNumber;
            if (!model || !line || (args.line && (args.version !== model.getVersionId() || args.uri !== model.uri.toString()))) return;
            const environment = accessor.get(IBrowserWorkbenchEnvironmentService);
            const config = accessor.get(IConfigurationService);
            const groups = accessor.get(IEditorGroupsService);
            const editors = accessor.get(IEditorService);
            const version = model.getVersionId();
            const conflicts = await scan(model, environment);
            if (editor.getModel() !== model || model.getVersionId() !== version) return;
            const navigate = (previous: boolean) => {
                const target = previous
                    ? conflicts.findLast(c => c.start < line) ?? conflicts.at(-1)
                    : conflicts.find(c => c.start > line) ?? conflicts[0];
                if (!target) return;
                editor.setPosition({ lineNumber: target.start, column: 1 });
                editor.revealLineInCenter(target.start);
            };
            if (action === 'next' || action === 'previous') return navigate(action === 'previous');
            const current = conflicts.find(c => c.start <= line && line <= c.end);
            if (action === 'compare') {
                if (!current) return;
                const side = (name: string) => ({ resource: URI.from({
                    scheme: 'merge-conflict', path: model.uri.path, query: model.uri.toString(),
                    fragment: `${model.getVersionId()}:${current.start}:${name}`
                }) });
                const position = config.getValue<string>('merge-conflict.diffViewPosition');
                const group = position === 'Current' ? groups.activeGroup :
                    groups.addGroup(groups.activeGroup, position === 'Below' ? GroupDirection.DOWN : GroupDirection.RIGHT);
                await editors.openEditor({ original: side('current'), modified: side('incoming'), label }, group);
                return;
            }
            if (editor.getOption(EditorOption.readOnly)) return;
            const targets = action.startsWith('accept.all-') ? conflicts : current ? [current] : [];
            if (!targets.length) return;
            const edits = [];
            for (const conflict of targets) {
                let side: 'current' | 'incoming' | 'both' = action.endsWith('current') ? 'current' : action.endsWith('incoming') ? 'incoming' : 'both';
                if (action === 'accept.selection') {
                    if (line < (conflict.base ?? conflict.separator)) side = 'current';
                    else if (line > conflict.separator) side = 'incoming';
                    else return;
                }
                const range = model.validateRange(new Range(conflict.start, 1, conflict.end + 1, 1));
                edits.push({ range, text: content(model, conflict, side) });
            }
            editor.pushUndoStop();
            editor.executeEdits('merge-conflict', edits);
            editor.pushUndoStop();
            if (targets.length === 1 && config.getValue('merge-conflict.autoNavigateNextConflict.enabled')) {
                const remaining = await scan(model, environment);
                if (editor.getModel() !== model) return;
                const next = remaining.find(c => c.start >= targets[0].start) ?? remaining[0];
                if (next) {
                    editor.setPosition({ lineNumber: next.start, column: 1 });
                    editor.revealLineInCenter(next.start);
                }
            }
        }
    });
}
