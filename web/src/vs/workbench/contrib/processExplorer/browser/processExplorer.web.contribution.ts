/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from '@vswork/core/nls.js';
import { SyncDescriptor } from '@vswork/platform/instantiation/common/descriptors.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';

import { EditorPaneDescriptor, IEditorPaneRegistry } from '@/vs/workbench/browser/editor.js';
import { EditorExtensions } from '@/vs/workbench/common/editor.js';
import { ProcessExplorerEditor } from '@/vs/workbench/contrib/processExplorer/browser/processExplorerEditor.js';
import { ProcessExplorerEditorInput } from '@/vs/workbench/contrib/processExplorer/browser/processExplorerEditorInput.js';

Registry.as<IEditorPaneRegistry>(EditorExtensions.EditorPane).registerEditorPane(
    EditorPaneDescriptor.create(
        ProcessExplorerEditor,
        ProcessExplorerEditor.ID,
        localize('processExplorer', 'Process Explorer')
    ),
    [new SyncDescriptor(ProcessExplorerEditorInput)]
);
