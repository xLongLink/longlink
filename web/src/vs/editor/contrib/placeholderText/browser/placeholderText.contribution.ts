/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import '@/vs/editor/contrib/placeholderText/browser/placeholderText.css';
import { localize } from '@vswork/core/nls.js';
import { wrapInReloadableClass1 } from '@vswork/platform/observable/common/wrapInReloadableClass.js';
import { registerColor } from '@vswork/platform/theme/common/colorUtils.js';

import { EditorContributionInstantiation, registerEditorContribution } from '@/vs/editor/browser/editorExtensions.js';
import { ghostTextForeground } from '@/vs/editor/common/core/editorColorRegistry.js';
import { PlaceholderTextContribution } from '@/vs/editor/contrib/placeholderText/browser/placeholderTextContribution.js';

registerEditorContribution(
    PlaceholderTextContribution.ID,
    wrapInReloadableClass1(() => PlaceholderTextContribution),
    EditorContributionInstantiation.Eager
);

registerColor(
    'editor.placeholder.foreground',
    ghostTextForeground,
    localize('placeholderForeground', 'Foreground color of the placeholder text in the editor.')
);
