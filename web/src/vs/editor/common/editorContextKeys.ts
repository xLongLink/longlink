/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as nls from '@vswork/core/nls.js';
import { RawContextKey } from '@vswork/platform/contextkey/common/contextkey.js';

export class EditorContextKeys {
    static readonly editorSimpleInput = new RawContextKey<boolean>('editorSimpleInput', false, true);
    /**
     * A context key that is set when the editor's text has focus (cursor is blinking).
     * Is false when focus is in simple editor widgets (repl input, scm commit input).
     */
    static readonly editorTextFocus = new RawContextKey<boolean>(
        'editorTextFocus',
        false,
        nls.localize('editorTextFocus', 'Whether the editor text has focus (cursor is blinking)')
    );
    /**
     * A context key that is set when the editor's text or an editor's widget has focus.
     */
    static readonly focus = new RawContextKey<boolean>(
        'editorFocus',
        false,
        nls.localize(
            'editorFocus',
            'Whether the editor or an editor widget has focus (e.g. focus is in the find widget)'
        )
    );

    /**
     * A context key that is set when any editor input has focus (regular editor, repl input...).
     */
    static readonly textInputFocus = new RawContextKey<boolean>(
        'textInputFocus',
        false,
        nls.localize('textInputFocus', 'Whether an editor or a rich text input has focus (cursor is blinking)')
    );

    static readonly readOnly = new RawContextKey<boolean>(
        'editorReadonly',
        false,
        nls.localize('editorReadonly', 'Whether the editor is read-only')
    );
    static readonly inDiffEditor = new RawContextKey<boolean>(
        'inDiffEditor',
        false,
        nls.localize('inDiffEditor', 'Whether the context is a diff editor')
    );
    static readonly isEmbeddedDiffEditor = new RawContextKey<boolean>(
        'isEmbeddedDiffEditor',
        false,
        nls.localize('isEmbeddedDiffEditor', 'Whether the context is an embedded diff editor')
    );
    static readonly inMultiDiffEditor = new RawContextKey<boolean>(
        'inMultiDiffEditor',
        false,
        nls.localize('inMultiDiffEditor', 'Whether the context is a multi diff editor')
    );
    static readonly multiDiffEditorAllCollapsed = new RawContextKey<boolean>(
        'multiDiffEditorAllCollapsed',
        undefined,
        nls.localize('multiDiffEditorAllCollapsed', 'Whether all files in multi diff editor are collapsed')
    );
    static readonly multiDiffEditorItemAllUnchangedRegionsShown = new RawContextKey<boolean>(
        'multiDiffEditorItemAllUnchangedRegionsShown',
        false,
        nls.localize(
            'multiDiffEditorItemAllUnchangedRegionsShown',
            'Whether all unchanged regions of a multi diff editor file are revealed'
        )
    );
    static readonly multiDiffEditorRenderSideBySide = new RawContextKey<boolean>(
        'multiDiffEditorRenderSideBySide',
        true,
        nls.localize(
            'multiDiffEditorRenderSideBySide',
            'Whether the multi diff editor renders diffs side by side instead of inline'
        )
    );
    static readonly hasChanges = new RawContextKey<boolean>(
        'diffEditorHasChanges',
        false,
        nls.localize('diffEditorHasChanges', 'Whether the diff editor has changes')
    );
    static readonly comparingMovedCode = new RawContextKey<boolean>(
        'comparingMovedCode',
        false,
        nls.localize('comparingMovedCode', 'Whether a moved code block is selected for comparison')
    );
    static readonly accessibleDiffViewerVisible = new RawContextKey<boolean>(
        'accessibleDiffViewerVisible',
        false,
        nls.localize('accessibleDiffViewerVisible', 'Whether the accessible diff viewer is visible')
    );
    static readonly diffEditorRenderSideBySideInlineBreakpointReached = new RawContextKey<boolean>(
        'diffEditorRenderSideBySideInlineBreakpointReached',
        false,
        nls.localize(
            'diffEditorRenderSideBySideInlineBreakpointReached',
            'Whether the diff editor render side by side inline breakpoint is reached'
        )
    );
    static readonly diffEditorInlineMode = new RawContextKey<boolean>(
        'diffEditorInlineMode',
        false,
        nls.localize('diffEditorInlineMode', 'Whether inline mode is active')
    );
    static readonly diffEditorTemporaryInlineMode = new RawContextKey<boolean>(
        'diffEditorTemporaryInlineMode',
        false,
        nls.localize(
            'diffEditorTemporaryInlineMode',
            'Whether inline mode is temporarily active after manually resizing the diff editor'
        )
    );
    static readonly diffEditorAutomaticRenderSideBySide = new RawContextKey<boolean>(
        'diffEditorAutomaticRenderSideBySide',
        true,
        nls.localize(
            'diffEditorAutomaticRenderSideBySide',
            'Whether automatic diff editor layout would render side by side'
        )
    );

    static readonly diffEditorOriginalWritable = new RawContextKey<boolean>(
        'diffEditorOriginalWritable',
        false,
        nls.localize('diffEditorOriginalWritable', 'Whether modified is writable in the diff editor')
    );
    static readonly diffEditorModifiedWritable = new RawContextKey<boolean>(
        'diffEditorModifiedWritable',
        false,
        nls.localize('diffEditorModifiedWritable', 'Whether modified is writable in the diff editor')
    );
    static readonly diffEditorOriginalUri = new RawContextKey<string>(
        'diffEditorOriginalUri',
        '',
        nls.localize('diffEditorOriginalUri', 'The uri of the original document')
    );
    static readonly diffEditorModifiedUri = new RawContextKey<string>(
        'diffEditorModifiedUri',
        '',
        nls.localize('diffEditorModifiedUri', 'The uri of the modified document')
    );

    static readonly columnSelection = new RawContextKey<boolean>(
        'editorColumnSelection',
        false,
        nls.localize('editorColumnSelection', 'Whether `editor.columnSelection` is enabled')
    );
    static readonly writable = EditorContextKeys.readOnly.toNegated();
    static readonly hasNonEmptySelection = new RawContextKey<boolean>(
        'editorHasSelection',
        false,
        nls.localize('editorHasSelection', 'Whether the editor has text selected')
    );
    static readonly hasOnlyEmptySelection = EditorContextKeys.hasNonEmptySelection.toNegated();
    static readonly hasMultipleSelections = new RawContextKey<boolean>(
        'editorHasMultipleSelections',
        false,
        nls.localize('editorHasMultipleSelections', 'Whether the editor has multiple selections')
    );
    static readonly hasSingleSelection = EditorContextKeys.hasMultipleSelections.toNegated();
    static readonly tabMovesFocus = new RawContextKey<boolean>(
        'editorTabMovesFocus',
        false,
        nls.localize('editorTabMovesFocus', 'Whether `Tab` will move focus out of the editor')
    );
    static readonly tabDoesNotMoveFocus = EditorContextKeys.tabMovesFocus.toNegated();
    static readonly isInEmbeddedEditor = new RawContextKey<boolean>('isInEmbeddedEditor', false, true);
    static readonly canUndo = new RawContextKey<boolean>('canUndo', false, true);
    static readonly canRedo = new RawContextKey<boolean>('canRedo', false, true);

    static readonly hoverVisible = new RawContextKey<boolean>(
        'editorHoverVisible',
        false,
        nls.localize('editorHoverVisible', 'Whether the editor hover is visible')
    );
    static readonly hoverFocused = new RawContextKey<boolean>(
        'editorHoverFocused',
        false,
        nls.localize('editorHoverFocused', 'Whether the editor hover is focused')
    );

    static readonly stickyScrollFocused = new RawContextKey<boolean>(
        'stickyScrollFocused',
        false,
        nls.localize('stickyScrollFocused', 'Whether the sticky scroll is focused')
    );
    static readonly stickyScrollVisible = new RawContextKey<boolean>(
        'stickyScrollVisible',
        false,
        nls.localize('stickyScrollVisible', 'Whether the sticky scroll is visible')
    );

    static readonly standaloneColorPickerVisible = new RawContextKey<boolean>(
        'standaloneColorPickerVisible',
        false,
        nls.localize('standaloneColorPickerVisible', 'Whether the standalone color picker is visible')
    );
    static readonly standaloneColorPickerFocused = new RawContextKey<boolean>(
        'standaloneColorPickerFocused',
        false,
        nls.localize('standaloneColorPickerFocused', 'Whether the standalone color picker is focused')
    );

    static readonly isComposing = new RawContextKey<boolean>(
        'isComposing',
        false,
        nls.localize('isComposing', 'Whether the editor is in the composition mode')
    );

    /**
     * A context key that is set when an editor is part of a larger editor, like notebooks or
     * (future) a diff editor
     */
    static readonly inCompositeEditor = new RawContextKey<boolean>(
        'inCompositeEditor',
        undefined,
        nls.localize('inCompositeEditor', 'Whether the editor is part of a larger editor (e.g. notebooks)')
    );
    static readonly notInCompositeEditor = EditorContextKeys.inCompositeEditor.toNegated();

    // -- mode context keys
    static readonly languageId = new RawContextKey<string>(
        'editorLangId',
        '',
        nls.localize('editorLangId', 'The language identifier of the editor')
    );
    static readonly hasCompletionItemProvider = new RawContextKey<boolean>(
        'editorHasCompletionItemProvider',
        false,
        nls.localize('editorHasCompletionItemProvider', 'Whether the editor has a completion item provider')
    );
    static readonly hasCodeActionsProvider = new RawContextKey<boolean>(
        'editorHasCodeActionsProvider',
        false,
        nls.localize('editorHasCodeActionsProvider', 'Whether the editor has a code actions provider')
    );
    static readonly hasCodeLensProvider = new RawContextKey<boolean>(
        'editorHasCodeLensProvider',
        false,
        nls.localize('editorHasCodeLensProvider', 'Whether the editor has a code lens provider')
    );
    static readonly hasDefinitionProvider = new RawContextKey<boolean>(
        'editorHasDefinitionProvider',
        false,
        nls.localize('editorHasDefinitionProvider', 'Whether the editor has a definition provider')
    );
    static readonly hasDeclarationProvider = new RawContextKey<boolean>(
        'editorHasDeclarationProvider',
        false,
        nls.localize('editorHasDeclarationProvider', 'Whether the editor has a declaration provider')
    );
    static readonly hasImplementationProvider = new RawContextKey<boolean>(
        'editorHasImplementationProvider',
        false,
        nls.localize('editorHasImplementationProvider', 'Whether the editor has an implementation provider')
    );
    static readonly hasTypeDefinitionProvider = new RawContextKey<boolean>(
        'editorHasTypeDefinitionProvider',
        false,
        nls.localize('editorHasTypeDefinitionProvider', 'Whether the editor has a type definition provider')
    );
    static readonly hasHoverProvider = new RawContextKey<boolean>(
        'editorHasHoverProvider',
        false,
        nls.localize('editorHasHoverProvider', 'Whether the editor has a hover provider')
    );
    static readonly hasDocumentHighlightProvider = new RawContextKey<boolean>(
        'editorHasDocumentHighlightProvider',
        false,
        nls.localize('editorHasDocumentHighlightProvider', 'Whether the editor has a document highlight provider')
    );
    static readonly hasDocumentSymbolProvider = new RawContextKey<boolean>(
        'editorHasDocumentSymbolProvider',
        false,
        nls.localize('editorHasDocumentSymbolProvider', 'Whether the editor has a document symbol provider')
    );
    static readonly hasReferenceProvider = new RawContextKey<boolean>(
        'editorHasReferenceProvider',
        false,
        nls.localize('editorHasReferenceProvider', 'Whether the editor has a reference provider')
    );
    static readonly hasRenameProvider = new RawContextKey<boolean>(
        'editorHasRenameProvider',
        false,
        nls.localize('editorHasRenameProvider', 'Whether the editor has a rename provider')
    );
    static readonly hasSignatureHelpProvider = new RawContextKey<boolean>(
        'editorHasSignatureHelpProvider',
        false,
        nls.localize('editorHasSignatureHelpProvider', 'Whether the editor has a signature help provider')
    );
    static readonly hasInlayHintsProvider = new RawContextKey<boolean>(
        'editorHasInlayHintsProvider',
        false,
        nls.localize('editorHasInlayHintsProvider', 'Whether the editor has an inline hints provider')
    );

    // -- mode context keys: formatting
    static readonly hasDocumentFormattingProvider = new RawContextKey<boolean>(
        'editorHasDocumentFormattingProvider',
        false,
        nls.localize('editorHasDocumentFormattingProvider', 'Whether the editor has a document formatting provider')
    );
    static readonly hasDocumentSelectionFormattingProvider = new RawContextKey<boolean>(
        'editorHasDocumentSelectionFormattingProvider',
        false,
        nls.localize(
            'editorHasDocumentSelectionFormattingProvider',
            'Whether the editor has a document selection formatting provider'
        )
    );
    static readonly hasMultipleDocumentFormattingProvider = new RawContextKey<boolean>(
        'editorHasMultipleDocumentFormattingProvider',
        false,
        nls.localize(
            'editorHasMultipleDocumentFormattingProvider',
            'Whether the editor has multiple document formatting providers'
        )
    );
    static readonly hasMultipleDocumentSelectionFormattingProvider = new RawContextKey<boolean>(
        'editorHasMultipleDocumentSelectionFormattingProvider',
        false,
        nls.localize(
            'editorHasMultipleDocumentSelectionFormattingProvider',
            'Whether the editor has multiple document selection formatting providers'
        )
    );

    static readonly selectionHasDiagnostics = new RawContextKey<boolean>(
        'editorSelectionHasDiagnostics',
        false,
        nls.localize(
            'editorSelectionHasDiagnostics',
            'Whether any diagnostic is present in the current editor selection'
        )
    );
}
