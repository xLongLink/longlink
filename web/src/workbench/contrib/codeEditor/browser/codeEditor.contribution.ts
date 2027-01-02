/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { registerWorkbenchContribution2, WorkbenchPhase } from '@/workbench/common/contributions.js';
import { LanguageConfigurationFileHandler } from '@/workbench/contrib/codeEditor/common/languageConfigurationExtensionPoint.js';
import '@/workbench/contrib/codeEditor/browser/menuPreventer.js';
import '@/workbench/contrib/codeEditor/browser/accessibility/accessibility.js';
import '@/workbench/contrib/codeEditor/browser/diffEditorHelper.js';
import '@/workbench/contrib/codeEditor/browser/editorFeatures.js';
import '@/workbench/contrib/codeEditor/browser/editorFindAccessibilityHelp.js';
import '@/workbench/contrib/codeEditor/browser/editorSettingsMigration.js';
import '@/workbench/contrib/codeEditor/browser/inspectKeybindings.js';
import '@/workbench/contrib/codeEditor/browser/largeFileOptimizations.js';
import '@/workbench/contrib/codeEditor/browser/inspectEditorTokens/inspectEditorTokens.js';
import '@/workbench/contrib/codeEditor/browser/quickaccess/gotoLineQuickAccess.js';
import '@/workbench/contrib/codeEditor/browser/quickaccess/gotoSymbolQuickAccess.js';
import '@/workbench/contrib/codeEditor/browser/saveParticipants.js';
import '@/workbench/contrib/codeEditor/browser/toggleColumnSelection.js';
import '@/workbench/contrib/codeEditor/browser/toggleMinimap.js';
import '@/workbench/contrib/codeEditor/browser/toggleOvertype.js';
import '@/workbench/contrib/codeEditor/browser/toggleMultiCursorModifier.js';
import '@/workbench/contrib/codeEditor/browser/toggleRenderControlCharacter.js';
import '@/workbench/contrib/codeEditor/browser/toggleRenderWhitespace.js';
import '@/workbench/contrib/codeEditor/browser/toggleWordWrap.js';
import '@/workbench/contrib/codeEditor/browser/emptyTextEditorHint/emptyTextEditorHint.js';
import '@/workbench/contrib/codeEditor/browser/workbenchReferenceSearch.js';
import '@/workbench/contrib/codeEditor/browser/editorLineNumberMenu.js';

registerWorkbenchContribution2(
    'workbench.contrib.languageConfiguration',
    LanguageConfigurationFileHandler,
    WorkbenchPhase.BlockStartup
);
