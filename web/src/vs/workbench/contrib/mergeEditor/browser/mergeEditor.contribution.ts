/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from '@vswork/core/nls.js';
import { AccessibleViewRegistry } from '@vswork/platform/accessibility/browser/accessibleViewRegistry.js';
import { registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { Extensions, IConfigurationRegistry } from '@vswork/platform/configuration/common/configurationRegistry.js';
import { SyncDescriptor } from '@vswork/platform/instantiation/common/descriptors.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';

import { EditorPaneDescriptor, IEditorPaneRegistry } from '@/vs/workbench/browser/editor.js';
import { registerWorkbenchContribution2, WorkbenchPhase } from '@/vs/workbench/common/contributions.js';
import { EditorExtensions, IEditorFactoryRegistry } from '@/vs/workbench/common/editor.js';
import {
    AcceptAllCombination,
    AcceptAllInput1,
    AcceptAllInput2,
    AcceptMerge,
    CompareInput1WithBaseCommand,
    CompareInput2WithBaseCommand,
    GoToNextUnhandledConflict,
    GoToPreviousUnhandledConflict,
    OpenBaseFile,
    OpenMergeEditor,
    OpenResultResource,
    ResetCloseWithConflictsChoice,
    ResetToBaseAndAutoMergeCommand,
    SetColumnLayout,
    SetMixedLayout,
    ShowHideBase,
    ShowHideCenterBase,
    ShowHideTopBase,
    ShowNonConflictingChanges,
    ToggleActiveConflictInput1,
    ToggleActiveConflictInput2,
    ToggleBetweenInputs
} from '@/vs/workbench/contrib/mergeEditor/browser/commands/commands.js';
import {
    MergeEditorCopyContentsToJSON,
    MergeEditorLoadContentsFromFolder,
    MergeEditorSaveContentsToFolder
} from '@/vs/workbench/contrib/mergeEditor/browser/commands/devCommands.js';
import { MergeEditorAccessibilityHelpProvider } from '@/vs/workbench/contrib/mergeEditor/browser/mergeEditorAccessibilityHelp.js';
import { MergeEditorInput } from '@/vs/workbench/contrib/mergeEditor/browser/mergeEditorInput.js';
import { MergeEditorSerializer } from '@/vs/workbench/contrib/mergeEditor/browser/mergeEditorSerializer.js';
import {
    MergeEditor,
    MergeEditorOpenHandlerContribution,
    MergeEditorResolverContribution
} from '@/vs/workbench/contrib/mergeEditor/browser/view/mergeEditor.js';

Registry.as<IEditorPaneRegistry>(EditorExtensions.EditorPane).registerEditorPane(
    EditorPaneDescriptor.create(MergeEditor, MergeEditor.ID, localize('name', 'Merge Editor')),
    [new SyncDescriptor(MergeEditorInput)]
);

Registry.as<IEditorFactoryRegistry>(EditorExtensions.EditorFactory).registerEditorSerializer(
    MergeEditorInput.ID,
    MergeEditorSerializer
);

Registry.as<IConfigurationRegistry>(Extensions.Configuration).registerConfiguration({
    properties: {
        'mergeEditor.diffAlgorithm': {
            type: 'string',
            enum: ['legacy', 'advanced', 'advanced-external', 'advanced-wasm'],
            default: 'advanced-wasm',
            markdownEnumDescriptions: [
                localize('diffAlgorithm.legacy', 'Uses the legacy diffing algorithm.'),
                localize('diffAlgorithm.advanced', 'Uses the advanced diffing algorithm.'),
                localize(
                    'diffAlgorithm.advancedExternal',
                    'Uses the advanced diffing algorithm from the external `@vscode/diff` package (pure JavaScript).'
                ),
                localize(
                    'diffAlgorithm.advancedWasm',
                    'Uses the advanced diffing algorithm from the external `@vscode/diff` package (WebAssembly).'
                )
            ]
        },
        'mergeEditor.showDeletionMarkers': {
            type: 'boolean',
            default: true,
            description: 'Controls if deletions in base or one of the inputs should be indicated by a vertical bar.'
        }
    }
});

registerAction2(OpenResultResource);
registerAction2(SetMixedLayout);
registerAction2(SetColumnLayout);
registerAction2(OpenMergeEditor);
registerAction2(OpenBaseFile);
registerAction2(ShowNonConflictingChanges);
registerAction2(ShowHideBase);
registerAction2(ShowHideTopBase);
registerAction2(ShowHideCenterBase);

registerAction2(GoToNextUnhandledConflict);
registerAction2(GoToPreviousUnhandledConflict);

registerAction2(ToggleActiveConflictInput1);
registerAction2(ToggleActiveConflictInput2);

registerAction2(CompareInput1WithBaseCommand);
registerAction2(CompareInput2WithBaseCommand);

registerAction2(AcceptAllInput1);
registerAction2(AcceptAllInput2);

registerAction2(ResetToBaseAndAutoMergeCommand);

registerAction2(AcceptMerge);
registerAction2(ResetCloseWithConflictsChoice);
registerAction2(AcceptAllCombination);

registerAction2(ToggleBetweenInputs);

// Dev Commands
registerAction2(MergeEditorCopyContentsToJSON);
registerAction2(MergeEditorSaveContentsToFolder);
registerAction2(MergeEditorLoadContentsFromFolder);

registerWorkbenchContribution2(
    MergeEditorOpenHandlerContribution.ID,
    MergeEditorOpenHandlerContribution,
    WorkbenchPhase.AfterRestored
);

registerWorkbenchContribution2(
    MergeEditorResolverContribution.ID,
    MergeEditorResolverContribution,
    WorkbenchPhase.BlockStartup /* only registers an editor resolver */
);

AccessibleViewRegistry.register(new MergeEditorAccessibilityHelpProvider());
