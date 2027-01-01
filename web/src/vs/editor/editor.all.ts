/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import '@/vs/editor/browser/coreCommands.js';
import '@/vs/editor/browser/widget/codeEditor/codeEditorWidget.js';
import '@/vs/editor/browser/widget/diffEditor/diffEditor.contribution.js';
import '@/vs/editor/contrib/anchorSelect/browser/anchorSelect.js';
import '@/vs/editor/contrib/bracketMatching/browser/bracketMatching.js';
import '@/vs/editor/contrib/caretOperations/browser/caretOperations.js';
import '@/vs/editor/contrib/caretOperations/browser/transpose.js';
import '@/vs/editor/contrib/clipboard/browser/clipboard.js';
import '@/vs/editor/contrib/codeAction/browser/codeActionContributions.js';
import '@/vs/editor/contrib/codelens/browser/codelensController.js';
import '@/vs/editor/contrib/colorPicker/browser/colorPickerContribution.js';
import '@/vs/editor/contrib/comment/browser/comment.js';
import '@/vs/editor/contrib/contextmenu/browser/contextmenu.js';
import '@/vs/editor/contrib/cursorUndo/browser/cursorUndo.js';
import '@/vs/editor/contrib/dnd/browser/dnd.js';
import '@/vs/editor/contrib/dropOrPasteInto/browser/copyPasteContribution.js';
import '@/vs/editor/contrib/dropOrPasteInto/browser/dropIntoEditorContribution.js';
import '@/vs/editor/contrib/find/browser/findController.js';
import '@/vs/editor/contrib/folding/browser/folding.js';
import '@/vs/editor/contrib/fontZoom/browser/fontZoom.js';
import '@/vs/editor/contrib/format/browser/formatActions.js';
import '@/vs/editor/contrib/documentSymbols/browser/documentSymbols.js';
import '@/vs/editor/contrib/inlineCompletions/browser/inlineCompletions.contribution.js';
import '@/vs/editor/contrib/inlineProgress/browser/inlineProgress.js';
import '@/vs/editor/contrib/gotoSymbol/browser/goToCommands.js';
import '@/vs/editor/contrib/gotoSymbol/browser/link/goToDefinitionAtPosition.js';
import '@/vs/editor/contrib/gotoError/browser/gotoError.js';
import '@/vs/editor/contrib/gotoError/browser/markerSelectionStatus.js';
import '@/vs/editor/contrib/gpu/browser/gpuActions.js';
import '@/vs/editor/contrib/hover/browser/hoverContribution.js';
import '@/vs/editor/contrib/indentation/browser/indentation.js';
import '@/vs/editor/contrib/inlayHints/browser/inlayHintsContribution.js';
import '@/vs/editor/contrib/inPlaceReplace/browser/inPlaceReplace.js';
import '@/vs/editor/contrib/insertFinalNewLine/browser/insertFinalNewLine.js';
import '@/vs/editor/contrib/lineSelection/browser/lineSelection.js';
import '@/vs/editor/contrib/linesOperations/browser/linesOperations.js';
import '@/vs/editor/contrib/linkedEditing/browser/linkedEditing.js';
import '@/vs/editor/contrib/links/browser/links.js';
import '@/vs/editor/contrib/longLinesHelper/browser/longLinesHelper.js';
import '@/vs/editor/contrib/middleScroll/browser/middleScroll.contribution.js';
import '@/vs/editor/contrib/multicursor/browser/multicursor.js';
import '@/vs/editor/contrib/parameterHints/browser/parameterHints.js';
import '@/vs/editor/contrib/placeholderText/browser/placeholderText.contribution.js';
import '@/vs/editor/contrib/rename/browser/rename.js';
import '@/vs/editor/contrib/sectionHeaders/browser/sectionHeaders.js';
import '@/vs/editor/contrib/semanticTokens/browser/documentSemanticTokens.js';
import '@/vs/editor/contrib/semanticTokens/browser/viewportSemanticTokens.js';
import '@/vs/editor/contrib/smartSelect/browser/smartSelect.js';
import '@/vs/editor/contrib/stickyScroll/browser/stickyScrollContribution.js';
import '@/vs/editor/contrib/structuralDiff/common/structuralDiff.contribution.js';
import '@/vs/editor/contrib/suggest/browser/suggestController.js';
import '@/vs/editor/contrib/suggest/browser/suggestInlineCompletions.js';
import '@/vs/editor/contrib/tokenization/browser/tokenization.js';
import '@/vs/editor/contrib/toggleTabFocusMode/browser/toggleTabFocusMode.js';
import '@/vs/editor/contrib/unicodeHighlighter/browser/unicodeHighlighter.js';
import '@/vs/editor/contrib/unusualLineTerminators/browser/unusualLineTerminators.js';
import '@/vs/editor/contrib/wordHighlighter/browser/wordHighlighter.js';
import '@/vs/editor/contrib/wordOperations/browser/wordOperations.js';
import '@/vs/editor/contrib/wordPartOperations/browser/wordPartOperations.js';
import '@/vs/editor/contrib/readOnlyMessage/browser/contribution.js';
import '@/vs/editor/contrib/diffEditorBreadcrumbs/browser/contribution.js';
import '@/vs/editor/contrib/floatingMenu/browser/floatingMenu.contribution.js';

// Load up these strings even in VSCode, even if they are not used
// in order to get them translated
import '@/vs/editor/common/standaloneStrings.js';

import '@vswork/ui/base/codicons/codiconStyles.js'; // The codicons are defined here and must be loaded
