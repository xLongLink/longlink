/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import '@/vs/editor/contrib/floatingMenu/browser/floatingMenu.css';
import { EditorContributionInstantiation, registerEditorContribution } from '@/vs/editor/browser/editorExtensions.js';
import { FloatingEditorToolbar } from '@/vs/editor/contrib/floatingMenu/browser/floatingMenu.js';

registerEditorContribution(
    FloatingEditorToolbar.ID,
    FloatingEditorToolbar,
    EditorContributionInstantiation.AfterFirstRender
);
