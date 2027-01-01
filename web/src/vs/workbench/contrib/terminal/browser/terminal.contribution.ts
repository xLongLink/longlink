/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { KeyCode, KeyMod } from '@vswork/core/common/keyCodes.js';
import { Schemas } from '@vswork/core/common/network.js';
import { URI } from '@vswork/core/common/uri.js';
import * as nls from '@vswork/core/nls.js';
import {
    Extensions as DragAndDropExtensions,
    IDragAndDropContributionRegistry,
    IDraggedResourceEditorInput
} from '@vswork/platform/dnd/browser/dnd.js';
import { SyncDescriptor } from '@vswork/platform/instantiation/common/descriptors.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';
import { ITerminalLogService } from '@vswork/platform/terminal/common/terminal.js';
import { TerminalLogService } from '@vswork/platform/terminal/common/terminalLogService.js';
import { registerTerminalPlatformConfiguration } from '@vswork/platform/terminal/common/terminalPlatformConfiguration.js';

import { AppearanceEditor, AppearanceEditorInput } from '@/vs/workbench/browser/appearanceCustomization/appearanceEditor.js';
import { EditorPaneDescriptor, IEditorPaneRegistry } from '@/vs/workbench/browser/editor.js';
import { ViewPaneContainer } from '@/vs/workbench/browser/parts/views/viewPaneContainer.js';
import { registerWorkbenchContribution2, WorkbenchPhase } from '@/vs/workbench/common/contributions.js';
import { EditorExtensions, IEditorFactoryRegistry } from '@/vs/workbench/common/editor.js';
import {
    Extensions as ViewContainerExtensions,
    IViewContainersRegistry,
    IViewsRegistry,
    ViewContainerLocation,
    WindowEnablement
} from '@/vs/workbench/common/views.js';
import { ITerminalProfileService, TERMINAL_VIEW_ID, TerminalCommandId } from '@/vs/workbench/contrib/terminal/common/terminal.js';
import { registerColors } from '@/vs/workbench/contrib/terminal/common/terminalColorRegistry.js';
import { registerTerminalConfiguration } from '@/vs/workbench/contrib/terminal/common/terminalConfiguration.js';
import { terminalStrings } from '@/vs/workbench/contrib/terminal/common/terminalStrings.js';
import { TerminalEditingService } from '@/vs/workbench/contrib/terminal/browser/terminalEditingService.js';
import { parseDroppedStrings } from '@/vs/workbench/contrib/terminal/browser/terminalUri.js';
import '@/vs/workbench/contrib/terminal/browser/media/terminal.css';
import '@/vs/workbench/contrib/terminal/browser/media/widgets.css';
import '@/vs/workbench/contrib/terminal/browser/media/xterm.css';
import { RemoteTerminalBackendContribution } from '@/vs/workbench/contrib/terminal/browser/remoteTerminalBackend.js';
import {
    ITerminalConfigurationService,
    ITerminalEditingService,
    ITerminalEditorService,
    ITerminalGroupService,
    ITerminalInstanceService,
    ITerminalService,
    TerminalDataTransfers,
    terminalEditorId
} from '@/vs/workbench/contrib/terminal/browser/terminal.js';
import {
    ITerminalAppearanceCustomization,
    registerTerminalActions,
    TerminalAppearanceCustomization,
    TerminalAppearanceMenuModality
} from '@/vs/workbench/contrib/terminal/browser/terminalActions.js';
import { setupTerminalCommands } from '@/vs/workbench/contrib/terminal/browser/terminalCommands.js';
import { TerminalConfigurationService } from '@/vs/workbench/contrib/terminal/browser/terminalConfigurationService.js';
import { TerminalEditor } from '@/vs/workbench/contrib/terminal/browser/terminalEditor.js';
import { TerminalEditorInput } from '@/vs/workbench/contrib/terminal/browser/terminalEditorInput.js';
import { TerminalInputSerializer } from '@/vs/workbench/contrib/terminal/browser/terminalEditorSerializer.js';
import { TerminalEditorService } from '@/vs/workbench/contrib/terminal/browser/terminalEditorService.js';
import { TerminalGroupService } from '@/vs/workbench/contrib/terminal/browser/terminalGroupService.js';
import { terminalViewIcon } from '@/vs/workbench/contrib/terminal/browser/terminalIcons.js';
import { TerminalInstanceService } from '@/vs/workbench/contrib/terminal/browser/terminalInstanceService.js';
import { TerminalMainContribution } from '@/vs/workbench/contrib/terminal/browser/terminalMainContribution.js';
import { setupTerminalMenus } from '@/vs/workbench/contrib/terminal/browser/terminalMenus.js';
import { TerminalProfileService } from '@/vs/workbench/contrib/terminal/browser/terminalProfileService.js';
import { TerminalService } from '@/vs/workbench/contrib/terminal/browser/terminalService.js';
import { TerminalViewPane } from '@/vs/workbench/contrib/terminal/browser/terminalView.js';

// Register services
registerSingleton(ITerminalLogService, TerminalLogService, InstantiationType.Delayed);
registerSingleton(ITerminalConfigurationService, TerminalConfigurationService, InstantiationType.Delayed);
registerSingleton(ITerminalService, TerminalService, InstantiationType.Delayed);
registerSingleton(ITerminalEditorService, TerminalEditorService, InstantiationType.Delayed);
registerSingleton(ITerminalEditingService, TerminalEditingService, InstantiationType.Delayed);
registerSingleton(ITerminalGroupService, TerminalGroupService, InstantiationType.Delayed);
registerSingleton(ITerminalInstanceService, TerminalInstanceService, InstantiationType.Delayed);
registerSingleton(ITerminalProfileService, TerminalProfileService, InstantiationType.Delayed);
registerSingleton(ITerminalAppearanceCustomization, TerminalAppearanceCustomization, InstantiationType.Delayed);

// Register workbench contributions
// This contribution blocks startup as it's critical to enable the web embedder window.createTerminal API
registerWorkbenchContribution2(TerminalMainContribution.ID, TerminalMainContribution, WorkbenchPhase.BlockStartup);
registerWorkbenchContribution2(
    RemoteTerminalBackendContribution.ID,
    RemoteTerminalBackendContribution,
    WorkbenchPhase.AfterRestored
);
registerWorkbenchContribution2(
    TerminalAppearanceMenuModality.ID,
    TerminalAppearanceMenuModality,
    WorkbenchPhase.Eventually
);

// Register configurations
registerTerminalPlatformConfiguration();
registerTerminalConfiguration();

// Register editor/dnd contributions
Registry.as<IEditorPaneRegistry>(EditorExtensions.EditorPane).registerEditorPane(
    EditorPaneDescriptor.create(
        AppearanceEditor,
        AppearanceEditor.ID,
        nls.localize('appearanceEditor', 'Appearance Editor')
    ),
    [new SyncDescriptor(AppearanceEditorInput)]
);
Registry.as<IEditorFactoryRegistry>(EditorExtensions.EditorFactory).registerEditorSerializer(
    TerminalEditorInput.ID,
    TerminalInputSerializer
);
Registry.as<IEditorPaneRegistry>(EditorExtensions.EditorPane).registerEditorPane(
    EditorPaneDescriptor.create(TerminalEditor, terminalEditorId, terminalStrings.terminal),
    [new SyncDescriptor(TerminalEditorInput)]
);
Registry.as<IDragAndDropContributionRegistry>(DragAndDropExtensions.DragAndDropContribution).register({
    dataFormatKey: TerminalDataTransfers.Terminals,
    getEditorInputs(data) {
        const editors: IDraggedResourceEditorInput[] = [];
        try {
            const terminalEditors = parseDroppedStrings(data);
            for (const terminalEditor of terminalEditors) {
                editors.push({ resource: URI.parse(terminalEditor) });
            }
        } catch {
            // Invalid transfer
        }
        return editors;
    },
    setData(resources, event) {
        const terminalResources = resources.filter(({ resource }) => resource.scheme === Schemas.vscodeTerminal);
        if (terminalResources.length) {
            event.dataTransfer?.setData(
                TerminalDataTransfers.Terminals,
                JSON.stringify(terminalResources.map(({ resource }) => resource.toString()))
            );
        }
    }
});

// Register views
const VIEW_CONTAINER = Registry.as<IViewContainersRegistry>(
    ViewContainerExtensions.ViewContainersRegistry
).registerViewContainer(
    {
        id: TERMINAL_VIEW_ID,
        title: nls.localize2('terminal', 'Terminal'),
        icon: terminalViewIcon,
        ctorDescriptor: new SyncDescriptor(ViewPaneContainer, [
            TERMINAL_VIEW_ID,
            { mergeViewWithContainerWhenSingleView: true }
        ]),
        storageId: TERMINAL_VIEW_ID,
        hideIfEmpty: true,
        order: 3,
        windowEnablement: WindowEnablement.Both
    },
    ViewContainerLocation.Panel,
    { doNotRegisterOpenCommand: true, isDefault: true }
);
Registry.as<IViewsRegistry>(ViewContainerExtensions.ViewsRegistry).registerViews(
    [
        {
            id: TERMINAL_VIEW_ID,
            name: nls.localize2('terminal', 'Terminal'),
            containerIcon: terminalViewIcon,
            canToggleVisibility: true,
            canMoveView: true,
            ctorDescriptor: new SyncDescriptor(TerminalViewPane),
            windowEnablement: WindowEnablement.Both,
            openCommandActionDescriptor: {
                id: TerminalCommandId.Toggle,
                mnemonicTitle: nls.localize(
                    { key: 'miToggleIntegratedTerminal', comment: ['&& denotes a mnemonic'] },
                    '&&Terminal'
                ),
                keybindings: {
                    primary: KeyMod.CtrlCmd | KeyCode.Backquote,
                    mac: { primary: KeyMod.WinCtrl | KeyCode.Backquote }
                },
                order: 3
            }
        }
    ],
    VIEW_CONTAINER
);

registerTerminalActions();

setupTerminalCommands();

setupTerminalMenus();

registerColors();
