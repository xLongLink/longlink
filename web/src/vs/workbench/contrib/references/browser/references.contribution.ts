/* SPDX-License-Identifier: MIT */

import { Codicon } from '@vswork/core/common/codicons.js';
import { KeyCode, KeyMod } from '@vswork/core/common/keyCodes.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize, localize2 } from '@vswork/core/nls.js';
import { ICodeEditorService } from '@vswork/editor/browser/services/codeEditorService.js';
import { Position } from '@vswork/editor/common/core/position.js';
import { Range } from '@vswork/editor/common/core/range.js';
import { EditorContextKeys } from '@vswork/editor/common/editorContextKeys.js';
import { LocationLink } from '@vswork/editor/common/languages.js';
import { Action2, MenuId, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { CommandsRegistry, ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import {
    Extensions as Configuration,
    IConfigurationRegistry
} from '@vswork/platform/configuration/common/configurationRegistry.js';
import { ContextKeyExpr, IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { SyncDescriptor } from '@vswork/platform/instantiation/common/descriptors.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { KeybindingWeight } from '@vswork/platform/keybinding/common/keybindingsRegistry.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';

import { ViewPaneContainer } from '@/vs/workbench/browser/parts/views/viewPaneContainer.js';
import { Extensions, IViewContainersRegistry, IViewsRegistry, ViewContainerLocation } from '@/vs/workbench/common/views.js';
import { IViewsService } from '@/vs/workbench/services/views/common/viewsService.js';
import { active, hasResult, mode, ReferencesView } from '@/vs/workbench/contrib/references/browser/referencesView.js';
import { Query } from '@/vs/workbench/contrib/references/browser/search.js';

const id = 'references-view';
const category = localize2('references', 'References');
const container = Registry.as<IViewContainersRegistry>(Extensions.ViewContainersRegistry).registerViewContainer(
    {
        id,
        title: category,
        icon: Codicon.references,
        hideIfEmpty: true,
        ctorDescriptor: new SyncDescriptor(ViewPaneContainer, [id, { mergeViewWithContainerWhenSingleView: true }])
    },
    ViewContainerLocation.Sidebar
);
Registry.as<IViewsRegistry>(Extensions.ViewsRegistry).registerViews(
    [
        {
            id: ReferencesView.ID,
            name: category,
            ctorDescriptor: new SyncDescriptor(ReferencesView),
            when: active,
            canMoveView: true,
            containerIcon: Codicon.references
        }
    ],
    container
);

const preference = 'references.preferredLocation';
Registry.as<IConfigurationRegistry>(Configuration.Configuration).registerConfiguration({
    id: 'references',
    properties: {
        [preference]: {
            type: 'string',
            enum: ['peek', 'view'],
            default: 'peek',
            description: localize('preferred', 'Show CodeLens references in a peek editor or in the References view.')
        }
    }
});

async function show(accessor: ServicesAccessor, query: Query, locations?: LocationLink[]) {
    active.bindTo(accessor.get(IContextKeyService)).set(true);
    const view = await accessor.get(IViewsService).openView<ReferencesView>(ReferencesView.ID, true);
    if (view) await view.run({ ...query, kind: view.direction(query.kind) }, locations);
}

CommandsRegistry.registerCommand(
    'editor.action.showReferences',
    (accessor, uri: URI, position: Position, locations: LocationLink[], ...rest: unknown[]) => {
        if (accessor.get(IConfigurationService).getValue(preference) !== 'view') {
            return accessor
                .get(ICommandService)
                .executeCommand('editor.action.peekLocations', uri, position, locations, ...rest);
        }
        if (
            !URI.isUri(uri) ||
            !Position.isIPosition(position) ||
            !Array.isArray(locations) ||
            !locations.every((item) => URI.isUri(item?.uri) && Range.isIRange(item.range))
        )
            throw new Error('Invalid reference locations');
        return show(accessor, { kind: 'references', uri, position: Position.lift(position) }, locations);
    }
);

const searches = [
    [
        'findReferences',
        localize2('find', 'Find All References'),
        'references',
        ContextKeyExpr.or(EditorContextKeys.hasReferenceProvider, ContextKeyExpr.has('resourceLangId')),
        KeyMod.Shift | KeyMod.Alt | KeyCode.F12
    ],
    [
        'findImplementations',
        localize2('impl', 'Find All Implementations'),
        'implementations',
        EditorContextKeys.hasImplementationProvider
    ],
    [
        'showCallHierarchy',
        localize2('calls', 'Show Call Hierarchy'),
        'incomingCalls',
        ContextKeyExpr.has('editorHasCallHierarchyProvider'),
        KeyMod.Shift | KeyMod.Alt | KeyCode.KeyH
    ],
    [
        'showTypeHierarchy',
        localize2('types', 'Show Type Hierarchy'),
        'subtypes',
        ContextKeyExpr.has('editorHasTypeHierarchyProvider')
    ]
] as const;
for (const [name, title, kind, precondition, primary] of searches) {
    registerAction2(
        class extends Action2 {
            constructor() {
                super({
                    id: `${id}.${name}`,
                    title,
                    category,
                    f1: true,
                    precondition,
                    menu: { id: MenuId.EditorContext, group: 'navigation', when: precondition, order: 9 },
                    keybinding: primary
                        ? {
                              primary,
                              when: EditorContextKeys.editorTextFocus,
                              weight: KeybindingWeight.WorkbenchContrib
                          }
                        : undefined
                });
            }
            run(accessor: ServicesAccessor) {
                const editors = accessor.get(ICodeEditorService);
                const editor = editors.getFocusedCodeEditor() ?? editors.getActiveCodeEditor();
                if (editor?.hasModel())
                    return show(accessor, { kind, uri: editor.getModel().uri, position: editor.getPosition() });
                return;
            }
        }
    );
}
CommandsRegistry.registerCommandAlias('references-view.find', 'references-view.findReferences');

const inView = ContextKeyExpr.equals('view', ReferencesView.ID);
const actions = [
    ['refresh', localize2('refresh', 'Refresh'), Codicon.refresh, (v: ReferencesView) => v.refresh(), hasResult],
    ['pickFromHistory', localize2('history', 'Show History'), Codicon.history, (v: ReferencesView) => v.pick(), active],
    ['clear', localize2('clear', 'Clear'), Codicon.clearAll, (v: ReferencesView) => v.clear(), hasResult],
    [
        'clearHistory',
        localize2('clearHistory', 'Clear History'),
        undefined,
        (v: ReferencesView) => v.clear(true),
        active
    ],
    [
        'next',
        localize2('next', 'Go to Next Reference'),
        undefined,
        (v: ReferencesView) => v.move(1),
        hasResult,
        KeyCode.F4
    ],
    [
        'prev',
        localize2('prev', 'Go to Previous Reference'),
        undefined,
        (v: ReferencesView) => v.move(-1),
        hasResult,
        KeyMod.Shift | KeyCode.F4
    ],
    [
        'showIncomingCalls',
        localize2('incoming', 'Show Incoming Calls'),
        Codicon.callIncoming,
        (v: ReferencesView) => v.changeDirection('incomingCalls'),
        mode.isEqualTo('outgoingCalls')
    ],
    [
        'showOutgoingCalls',
        localize2('outgoing', 'Show Outgoing Calls'),
        Codicon.callOutgoing,
        (v: ReferencesView) => v.changeDirection('outgoingCalls'),
        mode.isEqualTo('incomingCalls')
    ],
    [
        'showSubtypes',
        localize2('sub', 'Show Subtypes'),
        Codicon.typeHierarchySub,
        (v: ReferencesView) => v.changeDirection('subtypes'),
        mode.isEqualTo('supertypes')
    ],
    [
        'showSupertypes',
        localize2('super', 'Show Supertypes'),
        Codicon.typeHierarchySuper,
        (v: ReferencesView) => v.changeDirection('supertypes'),
        mode.isEqualTo('subtypes')
    ]
] as const;
for (const [name, title, icon, run, precondition, primary] of actions) {
    registerAction2(
        class extends Action2 {
            constructor() {
                super({
                    id: `${id}.${name}`,
                    category,
                    title,
                    icon,
                    precondition,
                    f1: true,
                    menu: primary
                        ? undefined
                        : {
                              id: MenuId.ViewTitle,
                              when: ContextKeyExpr.and(inView, precondition),
                              group: icon ? 'navigation' : undefined
                          },
                    keybinding: primary ? { primary, weight: KeybindingWeight.WorkbenchContrib } : undefined
                });
            }
            async run(accessor: ServicesAccessor) {
                const view = await accessor.get(IViewsService).openView<ReferencesView>(ReferencesView.ID, false);
                if (view) await run(view);
            }
        }
    );
}

CommandsRegistry.registerCommandAlias('references-view.refind', 'references-view.refresh');
for (const name of ['removeReferenceItem', 'removeCallItem', 'removeTypeItem', 'copy', 'copyAll', 'copyPath']) {
    CommandsRegistry.registerCommand(`${id}.${name}`, (accessor) => {
        const view = accessor.get(IViewsService).getViewWithId<ReferencesView>(ReferencesView.ID);
        if (name.startsWith('remove')) return view?.dismiss();
        return view?.copy(undefined, name === 'copyAll' ? 'all' : name === 'copyPath' ? 'path' : 'item');
    });
}
