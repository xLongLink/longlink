/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from '@/nls.js';
import { registerAction2 } from '@/platform/actions/common/actions.js';
import { SyncDescriptor } from '@/platform/instantiation/common/descriptors.js';
import { InstantiationType, registerSingleton } from '@/platform/instantiation/common/extensions.js';
import { Registry } from '@/platform/registry/common/platform.js';

import { EditorPaneDescriptor, IEditorPaneRegistry } from '@/workbench/browser/editor.js';
import { registerWorkbenchContribution2, WorkbenchPhase } from '@/workbench/common/contributions.js';
import { EditorExtensions, IEditorFactoryRegistry } from '@/workbench/common/editor.js';
import {
    CollapseAllAction,
    ExpandAllAction,
    FocusFileListAction,
    GoToFileAction,
    GoToNextChangeAction,
    GoToPreviousChangeAction,
    OpenMultiDiffEditorLayoutDebugAction,
    PositionFileListLeftAction,
    PositionFileListRightAction,
    ToggleFileListAction,
    ToggleSyncSplitViewAction,
    ViewFileListAsListAction,
    ViewFileListAsTreeAction
} from '@/workbench/contrib/multiDiffEditor/browser/actions.js';
import { MultiDiffEditor } from '@/ui/features/multiDiffEditor/multiDiffEditor.js';
import {
    MultiDiffEditorInput,
    MultiDiffEditorResolverContribution,
    MultiDiffEditorSerializer
} from '@/workbench/contrib/multiDiffEditor/browser/multiDiffEditorInput.js';
import { IMultiDiffSourceResolverService, MultiDiffSourceResolverService } from '@/workbench/contrib/multiDiffEditor/browser/multiDiffSourceResolverService.js';
import { OpenScmGroupAction, ScmMultiDiffSourceResolverContribution } from '@/workbench/contrib/multiDiffEditor/browser/scmMultiDiffSourceResolver.js';
import '@/workbench/contrib/multiDiffEditor/browser/multiDiffEditorAccessibilityHelp.js';

registerAction2(GoToFileAction);
registerAction2(GoToNextChangeAction);
registerAction2(GoToPreviousChangeAction);
registerAction2(FocusFileListAction);
registerAction2(ToggleFileListAction);
registerAction2(ViewFileListAsTreeAction);
registerAction2(ViewFileListAsListAction);
registerAction2(PositionFileListLeftAction);
registerAction2(PositionFileListRightAction);
registerAction2(CollapseAllAction);
registerAction2(ExpandAllAction);
registerAction2(OpenMultiDiffEditorLayoutDebugAction);
registerAction2(ToggleSyncSplitViewAction);

registerSingleton(IMultiDiffSourceResolverService, MultiDiffSourceResolverService, InstantiationType.Delayed);

// Editor Integration
registerWorkbenchContribution2(
    MultiDiffEditorResolverContribution.ID,
    MultiDiffEditorResolverContribution,
    WorkbenchPhase.BlockStartup /* only registering an editor resolver */
);

Registry.as<IEditorPaneRegistry>(EditorExtensions.EditorPane).registerEditorPane(
    EditorPaneDescriptor.create(MultiDiffEditor, MultiDiffEditor.ID, localize('name', 'Multi Diff Editor')),
    [new SyncDescriptor(MultiDiffEditorInput)]
);

Registry.as<IEditorFactoryRegistry>(EditorExtensions.EditorFactory).registerEditorSerializer(
    MultiDiffEditorInput.ID,
    MultiDiffEditorSerializer
);

// SCM integration
registerAction2(OpenScmGroupAction);
registerWorkbenchContribution2(
    ScmMultiDiffSourceResolverContribution.ID,
    ScmMultiDiffSourceResolverContribution,
    WorkbenchPhase.BlockStartup /* only registering an editor resolver  */
);
