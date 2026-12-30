/* SPDX-License-Identifier: MIT */

import { RunOnceScheduler } from '@vswork/core/common/async.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { constObservable, observableValue } from '@vswork/core/common/observable.js';
import { basename, joinPath } from '@vswork/core/common/resources.js';
import { ResourceTree } from '@vswork/core/common/resourceTree.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize } from '@vswork/core/nls.js';
import { ILanguageService } from '@vswork/editor/common/languages/language.js';
import { IModelService } from '@vswork/editor/common/services/model.js';
import { ITextModelService } from '@vswork/editor/common/services/resolverService.js';
import { MenuId, MenuRegistry } from '@vswork/platform/actions/common/actions.js';
import { CommandsRegistry } from '@vswork/platform/commands/common/commands.js';
import { ContextKeyExpr } from '@vswork/platform/contextkey/common/contextkey.js';
import { IDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { INotificationService } from '@vswork/platform/notification/common/notification.js';
import { IQuickInputService } from '@vswork/platform/quickinput/common/quickInput.js';
import { IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';

import { registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';
import { IEditorService } from '../../../services/editor/common/editorService.js';
import { IBrowserWorkbenchEnvironmentService } from '../../../services/environment/browser/environmentService.js';
import { ISCMInput, ISCMProvider, ISCMResource, ISCMResourceGroup, ISCMService } from '../../scm/common/scm.js';

class WorkspaceGit extends Disposable {
    constructor(
        @IBrowserWorkbenchEnvironmentService environment: IBrowserWorkbenchEnvironmentService,
        @IWorkspaceContextService context: IWorkspaceContextService,
        @ISCMService scm: ISCMService,
        @IModelService models: IModelService,
        @IEditorService editors: IEditorService,
        @ITextModelService resolver: ITextModelService,
        @ILanguageService languages: ILanguageService,
        @IDialogService dialogs: IDialogService,
        @IQuickInputService quick: IQuickInputService,
        @INotificationService notifications: INotificationService,
        @ILogService log: ILogService
    ) {
        super();
        const files = environment.options?.workspaceFileSystem;
        const git = environment.options?.workspaceGit;
        const root = context.getWorkspace().folders[0]?.uri;
        if (!files || !git || root?.scheme !== 'vswork') {
            return;
        }
        const changed = this._register(new Emitter<void>());
        const count = observableValue('gitChanges', 0);
        const groups: ISCMResourceGroup[] = [];
        const commit = { id: 'vswork.git.commit', title: localize('commit', 'Commit Staged Changes') };
        const branch = observableValue('gitBranch', basename(root));
        const provider: ISCMProvider = {
            id: 'vswork.git',
            providerId: 'vswork.git',
            label: 'Git',
            name: basename(root),
            rootUri: root,
            groups,
            count,
            onDidChangeResources: changed.event,
            onDidChangeResourceGroups: changed.event,
            inputBoxTextModel: this._register(models.createModel('', null, root.with({ scheme: 'vscode-scm' }))),
            activeRepositoryName: constObservable(basename(root)),
            contextValue: constObservable(undefined),
            commitTemplate: constObservable(''),
            artifactProvider: constObservable(undefined),
            historyProvider: constObservable(undefined),
            acceptInputCommand: commit,
            actionButton: constObservable({ command: commit, enabled: true }),
            statusBarCommands: branch.map((name) => [
                {
                    id: 'vswork.git.branches',
                    title: `$(git-branch) ${name}`,
                    tooltip: localize('switchBranch', 'Switch Branch')
                }
            ]),
            getOriginalResource: () => Promise.resolve(null),
            dispose() {}
        };
        type Action = Parameters<typeof git>[0];
        const revision = (uri: URI, query: 'head' | 'index' | 'empty') => uri.with({ scheme: 'vswork-git', query });
        const refreshRevision = async (resource: URI) => {
            const action = resource.query;
            if (action !== 'head' && action !== 'index') return;
            const model = models.getModel(resource);
            if (!model) return;
            const { output } = await git(action, resource.with({ scheme: root.scheme, query: '' }));
            if (!model.isDisposed()) models.updateModel(model, output ?? '');
        };
        let input: ISCMInput | undefined;
        const refresh = async (op: Action, uri?: URI, value?: string) => {
            const result = await git(op, uri, value);
            if (!('changes' in result)) throw new Error('Missing repository status.');
            const { changes } = result;
            if (this._store.isDisposed) {
                return;
            }
            branch.set(result.branch || basename(root), undefined);
            groups.length = 0;
            for (const index of [true, false]) {
                const resources: ISCMResource[] = [];
                const group: ISCMResourceGroup = {
                    id: index ? 'index' : 'working',
                    provider,
                    resources,
                    label: index ? localize('staged', 'Staged Changes') : localize('changes', 'Changes'),
                    contextValue: undefined,
                    hideWhenEmpty: true,
                    onDidChange: Event.None,
                    onDidChangeResources: changed.event,
                    multiDiffEditorEnableViewChanges: false,
                    get resourceTree() {
                        const tree = new ResourceTree<ISCMResource, ISCMResourceGroup>(this, root);
                        for (const resource of resources) {
                            tree.add(resource.sourceUri, resource);
                        }
                        return tree;
                    }
                };
                for (const item of changes) {
                    const conflict = ['DD', 'AU', 'UD', 'UA', 'DU', 'AA', 'UU'].includes(item.index + item.working);
                    if (conflict && index) continue;
                    const state = conflict ? 'U' : index ? item.index : item.working;
                    if (state === ' ' || (index && state === '?')) {
                        continue;
                    }
                    const sourceUri = joinPath(root, item.path);
                    const original = revision(sourceUri, state === '?' || state === 'A' ? 'empty' : index ? 'head' : 'index');
                    const modified = state === 'D' ? revision(sourceUri, 'empty') : index ? revision(sourceUri, 'index') : sourceUri;
                    resources.push({
                        resourceGroup: group,
                        sourceUri,
                        contextValue: state,
                        decorations: { strikeThrough: state === 'D', tooltip: state },
                        command: undefined,
                        multiDiffEditorOriginalUri: undefined,
                        multiDiffEditorModifiedUri: undefined,
                        async open(preserveFocus) {
                            if (conflict) {
                                await editors.openEditor({ resource: sourceUri, options: { preserveFocus } });
                            } else if (environment.options?.gitSnapshots) {
                                await Promise.all([refreshRevision(original), refreshRevision(modified)]);
                                await editors.openEditor({
                                    original: { resource: original },
                                    modified: { resource: modified },
                                    label: index
                                        ? localize('stagedDiff', '{0} (Staged)', basename(sourceUri))
                                        : localize('workingDiff', '{0} (Working Tree)', basename(sourceUri)),
                                    options: { preserveFocus }
                                });
                            } else {
                                await show(index ? 'staged' : 'diff', sourceUri, preserveFocus);
                            }
                        }
                    });
                }
                if (resources.length) {
                    groups.push(group);
                }
            }
            count.set(changes.length, undefined);
            if (!input) {
                const repository = this._register(scm.registerSCMProvider(provider));
                input = repository.input;
                input.visible = true;
                input.placeholder = localize('message', 'Commit message');
            }
            changed.fire();
        };
        const show = async (action: 'diff' | 'staged' | 'history' | 'blame', uri: URI, preserveFocus = false) => {
            const resource = uri.with({ scheme: 'vswork-git', query: action });
            const existing = models.getModel(resource);
            if (existing) existing.setValue((await git(action, uri)).output ?? '');
            await editors.openEditor({ resource, label: `${basename(uri)} (${action})`, options: { preserveFocus } });
        };
        this._register(
            resolver.registerTextModelContentProvider('vswork-git', {
                async provideTextContent(resource) {
                    const action = resource.query;
                    const uri = resource.with({ scheme: root.scheme, query: '' });
                    if (action === 'head' || action === 'index' || action === 'empty') {
                        const text = action === 'empty' ? '' : (await git(action, uri)).output ?? '';
                        return models.getModel(resource) ??
                            models.createModel(text, languages.createByFilepathOrFirstLine(uri), resource);
                    }
                    if (action !== 'diff' && action !== 'staged' && action !== 'history' && action !== 'blame')
                        return null;
                    const { output } = await git(action, uri);
                    return (
                        models.getModel(resource) ??
                        models.createModel(
                            output ?? '',
                            languages.createById(action === 'diff' || action === 'staged' ? 'diff' : 'plaintext'),
                            resource
                        )
                    );
                }
            })
        );
        this._register(
            CommandsRegistry.registerCommand(commit.id, async () => {
                if (!input?.enabled) return;
                const message = input.value;
                if (!message.trim()) {
                    input.setFocus();
                    return;
                }
                input.enabled = false;
                try {
                    await refresh('commit', root, message);
                    if (input.value === message) input.setValue('', false);
                } finally {
                    input.enabled = true;
                }
            })
        );
        for (const [action, title] of [
            ['history', 'Show History'],
            ['branches', 'Switch Branch'],
            ['create', 'Create Branch'],
            ['deleteBranch', 'Delete Branch'],
            ['merge', 'Merge Branch'],
            ['fetch', 'Fetch'],
            ['pull', 'Pull (Fast-Forward Only)'],
            ['push', 'Push to Origin']
        ] as const) {
            const id = `vswork.git.${action}`;
            this._register(
                CommandsRegistry.registerCommand(id, async () => {
                    if (action === 'history') return show('history', root);
                    let value: string | undefined;
                    if (action === 'create') {
                        value = await quick.input({ prompt: 'New branch name' });
                        if (!value) return;
                    } else if (action === 'branches' || action === 'deleteBranch' || action === 'merge') {
                        const { output } = await git('branchChoices');
                        const names = output ? output.split('\n') : [];
                        value = (
                            await quick.pick(
                                names.map((label) => ({ label })),
                                { placeHolder: title }
                            )
                        )?.label;
                        if (!value) return;
                    }
                    if (action === 'deleteBranch' || action === 'push' || action === 'merge' || action === 'pull') {
                        if (
                            !(
                                await dialogs.confirm({
                                    message: `${title} ${value ?? branch.get()}?`,
                                    primaryButton: title
                                })
                            ).confirmed
                        )
                            return;
                    }
                    try {
                        await refresh(action === 'branches' ? 'switch' : action, root, value);
                        notifications.info(`Git: ${title} — ${branch.get()}`);
                    } catch (error) {
                        schedule.schedule(0);
                        throw error;
                    }
                })
            );
            this._register(
                MenuRegistry.appendMenuItem(MenuId.SCMTitle, {
                    command: { id, title },
                    group: 'git',
                    when: ContextKeyExpr.equals('scmProvider', provider.providerId)
                })
            );
        }
        for (const [action, title] of [
            ['history', 'File History'],
            ['blame', 'Blame'],
            ['discard', 'Discard Changes'],
            ['ours', 'Accept Current Version'],
            ['theirs', 'Accept Incoming Version']
        ] as const) {
            const id = `vswork.git.file.${action}`;
            const inspect = action === 'history' || action === 'blame';
            this._register(
                CommandsRegistry.registerCommand(id, async (_accessor, item: ISCMResource | URI) => {
                    const uri = URI.isUri(item) ? item : item.sourceUri;
                    if (action === 'history' || action === 'blame') return show(action, uri);
                    if (
                        !(
                            await dialogs.confirm({
                                message: `${title}: ${basename(uri)}?`,
                                detail: 'This overwrites the file on disk. This cannot be undone.',
                                primaryButton: title
                            })
                        ).confirmed
                    )
                        return;
                    await refresh(action, uri);
                })
            );
            const when = ContextKeyExpr.and(
                ContextKeyExpr.equals('scmProvider', provider.providerId),
                inspect ? undefined : ContextKeyExpr.equals('scmResourceGroup', 'working'),
                inspect
                    ? undefined
                    : action === 'discard'
                      ? ContextKeyExpr.and(
                            ContextKeyExpr.notEquals('scmResourceState', '?'),
                            ContextKeyExpr.notEquals('scmResourceState', 'U')
                        )
                      : ContextKeyExpr.equals('scmResourceState', 'U')
            );
            this._register(
                MenuRegistry.appendMenuItem(MenuId.SCMResourceContext, { command: { id, title }, group: 'git', when })
            );
            if (inspect)
                this._register(
                    MenuRegistry.appendMenuItem(MenuId.ExplorerContext, {
                        command: { id, title: `Git: ${title}` },
                        group: 'git',
                        when: ContextKeyExpr.and(
                            ContextKeyExpr.equals('resourceScheme', 'vswork'),
                            ContextKeyExpr.not('explorerResourceIsFolder')
                        )
                    })
                );
        }
        const schedule = this._register(
            new RunOnceScheduler(() => {
                refresh('status').catch((error) => log.debug('Git status', error));
            }, 350)
        );
        this._register(files.onDidChangeFile(() => schedule.schedule()));
        schedule.schedule(0);
        for (const [op, title, icon, group] of [
            ['stage', localize('stage', 'Stage Changes'), Codicon.add, 'working'],
            ['unstage', localize('unstage', 'Unstage Changes'), Codicon.remove, 'index'],
            ['status', localize('refresh', 'Refresh'), Codicon.refresh, undefined]
        ] as const) {
            const id = `vswork.git.${op}`;
            this._register(
                CommandsRegistry.registerCommand(id, async (_accessor, ...resources: ISCMResource[]) => {
                    if (op === 'status') {
                        return refresh(op);
                    }
                    for (const resource of resources) {
                        if (resource.resourceGroup.provider === provider) {
                            await refresh(op, resource.sourceUri);
                        }
                    }
                })
            );
            this._register(
                MenuRegistry.appendMenuItem(group ? MenuId.SCMResourceContext : MenuId.SCMTitle, {
                    command: { id, title, icon },
                    group: group ? 'inline' : 'navigation',
                    when: ContextKeyExpr.and(
                        ContextKeyExpr.equals('scmProvider', provider.providerId),
                        group ? ContextKeyExpr.equals('scmResourceGroup', group) : undefined
                    )
                })
            );
        }
    }
}

registerWorkbenchContribution2('vswork.workspaceGit', WorkspaceGit, WorkbenchPhase.AfterRestored);
