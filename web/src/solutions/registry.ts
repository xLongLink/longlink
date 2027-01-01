import { addDisposableListener } from '@vswork/core/browser/dom.js';
import { disposableTimeout } from '@vswork/core/common/async.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { DisposableStore, toDisposable } from '@vswork/core/common/lifecycle.js';
import { localize2 } from '@vswork/core/nls.js';
import { Action2, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { SyncDescriptor } from '@vswork/platform/instantiation/common/descriptors.js';
import type { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { INotificationService } from '@vswork/platform/notification/common/notification.js';
import { IQuickInputService } from '@vswork/platform/quickinput/common/quickInput.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';
import { ViewPane } from '@vswork/workbench/browser/parts/views/viewPane.js';
import { ViewPaneContainer } from '@vswork/workbench/browser/parts/views/viewPaneContainer.js';
import {
    Extensions,
    type IViewContainersRegistry,
    type IViewsRegistry,
    ViewContainerLocation
} from '@vswork/workbench/common/views.js';
import { IEditorService } from '@vswork/workbench/services/editor/common/editorService.js';
import { IViewsService } from '@vswork/workbench/services/views/common/viewsService.js';

import type { Session } from '../session.js';
import type { Solution, SolutionHost, View } from './catalog.js';
import { SolutionInput } from './editor.js';
import './sidebar.css';

export function registerSolutions(accessor: ServicesAccessor, host: SolutionHost, account?: Session['account']) {
    const store = new DisposableStore();
    const request = new AbortController();
    store.add(toDisposable(() => request.abort()));
    const editors = accessor.get(IEditorService);
    const views = accessor.get(IViewsService);
    const notifications = accessor.get(INotificationService);
    const picker = accessor.get(IQuickInputService);
    const containers = Registry.as<IViewContainersRegistry>(Extensions.ViewContainersRegistry);
    const registry = Registry.as<IViewsRegistry>(Extensions.ViewsRegistry);
    const installed = new Set<string>();

    async function show(solution: Solution, activate: boolean) {
        const id = `longlink.solution.${solution.id}`;
        if (installed.has(id)) {
            if (activate) await views.openViewContainer(id, true);
            return;
        }
        const manifest = await solution.manifest(request.signal);
        if (store.isDisposed || installed.has(id)) return;
        const title = { value: solution.name, original: solution.name };
        const icon = manifest.icon ? { id: manifest.icon } : Codicon.extensions;
        const container = containers.registerViewContainer(
            {
                id,
                title,
                icon,
                ctorDescriptor: new SyncDescriptor(ViewPaneContainer, [
                    id,
                    { mergeViewWithContainerWhenSingleView: true }
                ])
            },
            ViewContainerLocation.Sidebar
        );
        installed.add(id);
        function open(view: View) {
            const existing = editors.editors.find(
                (input) =>
                    input instanceof SolutionInput && input.solution.id === solution.id && input.view.id === view.id
            );
            return editors.openEditor(existing ?? new SolutionInput(solution, view), {
                pinned: true,
                revealIfOpened: true
            });
        }
        class Navigation extends ViewPane {
            protected override renderBody(parent: HTMLElement) {
                super.renderBody(parent);
                parent.classList.add('solution-navigation');
                for (const view of manifest.views) {
                    const button = document.createElement('button');
                    const glyph = document.createElement('x-icon');
                    glyph.name = view.icon ?? 'file';
                    button.append(glyph, view.title);
                    parent.append(button);
                    this._register(addDisposableListener(button, 'click', () => void open(view)));
                    const select = () => {
                        const active = editors.activeEditor;
                        button.setAttribute(
                            'aria-pressed',
                            String(
                                active instanceof SolutionInput && active.solution === solution && active.view === view
                            )
                        );
                    };
                    this._register(editors.onDidActiveEditorChange(select));
                    select();
                }
            }
        }
        const descriptor = {
            id: `${id}.views`,
            name: title,
            containerIcon: icon,
            ctorDescriptor: new SyncDescriptor(Navigation)
        };
        registry.registerViews([descriptor], container);
        store.add(
            toDisposable(() => {
                registry.deregisterViews([descriptor], container);
                containers.deregisterViewContainer(container);
            })
        );
        if (activate) {
            await views.openViewContainer(id, true);
            if (!store.isDisposed) await open(manifest.views[0]);
        }
    }

    function report(error: unknown) {
        if (!store.isDisposed) notifications.error(error instanceof Error ? error.message : 'Unable to load solution.');
    }
    if (host.standalone) {
        void show(host.standalone, true).catch(report);
        return store;
    }
    if (account) {
        const user = account.user?.id;
        const logout = () => {
            if (account.user?.id === user) return;
            for (const input of editors.editors) if (input instanceof SolutionInput) input.dispose();
            store.dispose();
        };
        account.addEventListener('change', logout);
        store.add(toDisposable(() => account.removeEventListener('change', logout)));
    }
    const restore = async (ids: string[], activate: boolean) => {
        if (!ids.length || store.isDisposed) return;
        const { running, pending } = await host.available(request.signal);
        if (store.isDisposed) return;
        for (const item of running) if (ids.includes(item.id)) void show(item, activate).catch(report);
        const waiting = pending.filter((id) => ids.includes(id));
        if (waiting.length) disposableTimeout(() => void restore(waiting, activate).catch(report), 5000, store);
    };
    void restore(host.installed(), false).catch(report);
    store.add(
        registerAction2(
            class extends Action2 {
                constructor() {
                    super({ id: 'longlink.addSolution', title: localize2('addSolution', 'Add solution'), f1: true });
                }
                async run() {
                    try {
                        const { running } = await host.available(request.signal);
                        if (store.isDisposed) return;
                        const choices = running.map((solution) => ({ label: solution.name, solution }));
                        const choice = await picker.pick(
                            [...choices, ...(host.create ? [{ label: 'Create solution', solution: undefined }] : [])],
                            { placeHolder: 'Add solution' }
                        );
                        if (!choice || store.isDisposed) return;
                        if (!choice.solution) {
                            host.create?.((id) => {
                                void restore([id], true).catch(report);
                                host.install(id);
                            });
                            return;
                        }
                        await show(choice.solution, true);
                        if (!store.isDisposed) host.install(choice.solution.id);
                    } catch (error) {
                        report(error);
                    }
                }
            }
        )
    );
    return store;
}
