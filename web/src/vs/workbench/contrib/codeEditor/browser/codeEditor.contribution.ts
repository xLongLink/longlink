/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { registerWorkbenchContribution2, WorkbenchPhase } from '@/vs/workbench/common/contributions.js';
import { LanguageConfigurationFileHandler } from '@/vs/workbench/contrib/codeEditor/common/languageConfigurationExtensionPoint.js';
import '@/vs/workbench/contrib/codeEditor/browser/menuPreventer.js';
import '@/vs/workbench/contrib/codeEditor/browser/accessibility/accessibility.js';
import '@/vs/workbench/contrib/codeEditor/browser/diffEditorHelper.js';
import '@/vs/workbench/contrib/codeEditor/browser/editorFeatures.js';
import '@/vs/workbench/contrib/codeEditor/browser/editorFindAccessibilityHelp.js';
import '@/vs/workbench/contrib/codeEditor/browser/editorSettingsMigration.js';
import '@/vs/workbench/contrib/codeEditor/browser/inspectKeybindings.js';
import '@/vs/workbench/contrib/codeEditor/browser/largeFileOptimizations.js';
import '@/vs/workbench/contrib/codeEditor/browser/inspectEditorTokens/inspectEditorTokens.js';
import '@/vs/workbench/contrib/codeEditor/browser/quickaccess/gotoLineQuickAccess.js';
import '@/vs/workbench/contrib/codeEditor/browser/quickaccess/gotoSymbolQuickAccess.js';
import '@/vs/workbench/contrib/codeEditor/browser/saveParticipants.js';
import '@/vs/workbench/contrib/codeEditor/browser/toggleColumnSelection.js';
import '@/vs/workbench/contrib/codeEditor/browser/toggleMinimap.js';
import '@/vs/workbench/contrib/codeEditor/browser/toggleOvertype.js';
import '@/vs/workbench/contrib/codeEditor/browser/toggleMultiCursorModifier.js';
import '@/vs/workbench/contrib/codeEditor/browser/toggleRenderControlCharacter.js';
import '@/vs/workbench/contrib/codeEditor/browser/toggleRenderWhitespace.js';
import '@/vs/workbench/contrib/codeEditor/browser/toggleWordWrap.js';
import '@/vs/workbench/contrib/codeEditor/browser/emptyTextEditorHint/emptyTextEditorHint.js';
import '@/vs/workbench/contrib/codeEditor/browser/workbenchReferenceSearch.js';
import '@/vs/workbench/contrib/codeEditor/browser/editorLineNumberMenu.js';

registerWorkbenchContribution2(
    'workbench.contrib.languageConfiguration',
    LanguageConfigurationFileHandler,
    WorkbenchPhase.BlockStartup
);
