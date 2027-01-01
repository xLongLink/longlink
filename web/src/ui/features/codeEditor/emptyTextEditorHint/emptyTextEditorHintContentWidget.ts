/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import '@/ui/features/codeEditor/emptyTextEditorHint/emptyTextEditorHint.css';
import { $, addDisposableListener, getActiveWindow } from '@/vs/base/browser/dom.js';
import { IContentActionHandler, renderFormattedText } from '@/vs/base/browser/formattedTextRenderer.js';
import { StandardMouseEvent } from '@/vs/base/browser/mouseEvent.js';
import { status } from '@/ui/base/aria/aria.js';
import { WorkbenchActionExecutedClassification, WorkbenchActionExecutedEvent } from '@/vs/base/common/actions.js';
import { onUnexpectedError } from '@/vs/base/common/errors.js';
import { Event } from '@/vs/base/common/event.js';
import { Disposable } from '@/vs/base/common/lifecycle.js';
import { localize } from '@/vs/nls.js';
import {
    ContentWidgetPositionPreference,
    ICodeEditor,
    IContentWidget,
    IContentWidgetPosition
} from '@/vs/editor/browser/editorBrowser.js';
import { ConfigurationChangedEvent, EditorOption } from '@/vs/editor/common/config/editorOptions.js';
import { Position } from '@/vs/editor/common/core/position.js';
import { ICommandService } from '@/vs/platform/commands/common/commands.js';
import { IConfigurationService } from '@/vs/platform/configuration/common/configuration.js';
import { IContextMenuService } from '@/vs/platform/contextview/browser/contextView.js';
import { IInstantiationService } from '@/vs/platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '@/vs/platform/keybinding/common/keybinding.js';
import { ITelemetryService } from '@/vs/platform/telemetry/common/telemetry.js';
import { ChangeLanguageAction } from '@/vs/workbench/browser/parts/editor/editorStatus.js';
import { IUntitledDocumentTelemetryService } from '@/vs/workbench/services/untitled/common/untitledDocumentTelemetry.js';
import { AccessibilityVerbositySettingId } from '@/vs/workbench/contrib/accessibility/browser/accessibilityConfiguration.js';
import { EmptyEditorHintReopener, markdownEditorId } from '@/vs/workbench/contrib/codeEditor/browser/emptyTextEditorHint/emptyEditorHintReopen.js';
import {
    EmptyEditorHintAction,
    EmptyEditorHintVariant,
    logEmptyEditorHintEvent
} from '@/vs/workbench/contrib/codeEditor/browser/emptyTextEditorHint/emptyTextEditorHintTelemetry.js';

export const emptyTextEditorHintSetting = 'workbench.editor.empty.hint';

interface IEmptyTextEditorHintContentWidgetOptions {
    readonly close: () => void;
}

/**
 * The classic hint: a single line with links, e.g. "Generate code (Ctrl+I), or select a language (Ctrl+K M)."
 */
export class EmptyTextEditorHintContentWidget extends Disposable implements IContentWidget {
    private static readonly ID = 'editor.widget.emptyHint';

    private domNode: HTMLElement | undefined;
    private isVisible = false;
    private ariaLabel: string = '';
    private readonly reopener: EmptyEditorHintReopener;

    readonly variant: EmptyEditorHintVariant;

    constructor(
        private readonly editor: ICodeEditor,
        private readonly offerMarkdownEditor: boolean,
        private readonly options: IEmptyTextEditorHintContentWidgetOptions,
        @ICommandService private readonly commandService: ICommandService,
        @IConfigurationService
        private readonly configurationService: IConfigurationService,
        @IKeybindingService private readonly keybindingService: IKeybindingService,
        @ITelemetryService private readonly telemetryService: ITelemetryService,
        @IContextMenuService
        private readonly contextMenuService: IContextMenuService,
        @IUntitledDocumentTelemetryService
        private readonly untitledDocumentTelemetryService: IUntitledDocumentTelemetryService,
        @IInstantiationService instantiationService: IInstantiationService
    ) {
        super();

        this.variant = offerMarkdownEditor ? 'classicMarkdownEditor' : 'classic';
        this.reopener = instantiationService.createInstance(EmptyEditorHintReopener, this.editor);
        this._register(
            this.editor.onDidChangeConfiguration((e: ConfigurationChangedEvent) => {
                if (this.domNode && e.hasChanged(EditorOption.fontInfo)) {
                    this.editor.applyFontInfo(this.domNode);
                }
            })
        );
        const onDidFocusEditorText = Event.debounce(this.editor.onDidFocusEditorText, () => undefined, 500);
        this._register(
            onDidFocusEditorText(() => {
                if (
                    this.editor.hasTextFocus() &&
                    this.isVisible &&
                    this.ariaLabel &&
                    this.configurationService.getValue(AccessibilityVerbositySettingId.EmptyEditorHint)
                ) {
                    status(this.ariaLabel);
                }
            })
        );
        this.editor.addContentWidget(this);
        this.logHintEvent('shown');
    }

    private logHintEvent(kind: 'shown' | 'action', action?: EmptyEditorHintAction): void {
        logEmptyEditorHintEvent(
            this.telemetryService,
            this.untitledDocumentTelemetryService,
            this.editor.getModel()?.uri,
            this.variant,
            kind,
            action
        );
    }

    getId(): string {
        return EmptyTextEditorHintContentWidget.ID;
    }

    close(action: 'closeEscape'): void {
        this.logHintEvent('action', action);
        this.options.close();
    }

    private disableHint(e?: MouseEvent) {
        const disableHint = () => {
            this.logHintEvent('action', 'dontShowAgain');
            this.configurationService.updateValue(emptyTextEditorHintSetting, 'hidden')?.catch(onUnexpectedError);
            this.dispose();
            this.editor.focus();
        };

        if (!e) {
            disableHint();
            return;
        }

        this.contextMenuService.showContextMenu({
            getAnchor: () => {
                return new StandardMouseEvent(getActiveWindow(), e);
            },
            getActions: () => {
                return [
                    {
                        id: 'workench.action.disableEmptyEditorHint',
                        label: localize('disableEditorEmptyHint', 'Disable Empty Editor Hint'),
                        tooltip: localize('disableEditorEmptyHint', 'Disable Empty Editor Hint'),
                        enabled: true,
                        class: undefined,
                        run: () => {
                            disableHint();
                        }
                    }
                ];
            }
        });
    }

    private getHint() {
        const languageOnClickOrTap = async (e: UIEvent) => {
            e.stopPropagation();
            this.logHintEvent('action', 'selectLanguage');
            // Need to focus editor before so current editor becomes active and the command is properly executed
            this.editor.focus();
            this.telemetryService.publicLog2<WorkbenchActionExecutedEvent, WorkbenchActionExecutedClassification>(
                'workbenchActionExecuted',
                { id: ChangeLanguageAction.ID, from: 'hint' }
            );
            await this.commandService.executeCommand(ChangeLanguageAction.ID);
            this.editor.focus();
        };
        const openInMarkdownEditor = async (e: UIEvent) => {
            e.stopPropagation();
            this.logHintEvent('action', 'openMarkdownEditor');
            // The reopen command works on the active editor, so make this editor the active one first
            this.editor.focus();
            await this.reopener.reopenWith(markdownEditorId);
        };

        // The handlers of the [[links]] of the message, in their order
        const linkHandlers: ((e: UIEvent) => void)[] = [
            languageOnClickOrTap,
            ...(this.offerMarkdownEditor ? [openInMarkdownEditor] : []),
            () => this.disableHint()
        ];
        const hintHandler: IContentActionHandler = {
            disposables: this._store,
            callback: (index, event) => linkHandlers[Number(index)]?.(event.browserEvent)
        };

        const keybindingsLookup = [ChangeLanguageAction.ID];
        const keybindingLabels = keybindingsLookup.map((id) => this.keybindingService.lookupKeybinding(id)?.getLabel());

        const { message, ariaLabel } = getHintTexts(this.offerMarkdownEditor, keybindingLabels.at(0));
        const hintElement = renderFormattedText(message, { actionHandler: hintHandler, renderCodeSegments: false });
        hintElement.style.fontStyle = 'italic';

        for (const anchor of hintElement.querySelectorAll('a')) {
            anchor.style.cursor = 'pointer';
        }

        return { hintElement, ariaLabel };
    }

    getDomNode(): HTMLElement {
        if (!this.domNode) {
            this.domNode = $('.empty-editor-hint');
            this.domNode.style.width = 'max-content';
            this.domNode.style.paddingLeft = '4px';

            const { hintElement, ariaLabel } = this.getHint();
            this.domNode.append(hintElement);
            this.ariaLabel = ariaLabel.concat(
                localize(
                    'disableHint',
                    ' Toggle {0} in settings to disable this hint.',
                    AccessibilityVerbositySettingId.EmptyEditorHint
                )
            );

            this._register(
                addDisposableListener(this.domNode, 'click', () => {
                    this.editor.focus();
                })
            );

            this.editor.applyFontInfo(this.domNode);
            const lineHeight = this.editor.getLineHeightForPosition(new Position(1, 1));
            this.domNode.style.lineHeight = lineHeight + 'px';
        }

        return this.domNode;
    }

    getPosition(): IContentWidgetPosition | null {
        return { position: { lineNumber: 1, column: 1 }, preference: [ContentWidgetPositionPreference.EXACT] };
    }

    override dispose(): void {
        super.dispose();

        this.editor.removeContentWidget(this);
    }
}

/**
 * The message of the classic hint, with its [[links]] in the order of their handlers, and its aria label.
 */
function getHintTexts(
    offerMarkdownEditor: boolean,
    languageKeybinding: string | null | undefined
): { message: string; ariaLabel: string } {
    if (offerMarkdownEditor) {
        return {
            message: localize(
                {
                    key: 'emptyTextEditorHintWithMarkdownEditor',
                    comment: [
                        'Preserve double-square brackets and their order',
                        'language refers to a programming language',
                        'Markdown Editor is the name of an editor'
                    ]
                },
                "[[Select a language]] ({0}) or [[open in Markdown Editor]] to get started. Start typing to dismiss or [[don't show]] this again.",
                languageKeybinding ?? ''
            ).replaceAll(' ()', ''),
            ariaLabel: localize(
                'defaultHintAriaLabelWithMarkdownEditor',
                'Execute {0} to select a language and get started, or open the file in the Markdown Editor. Start typing to dismiss.',
                languageKeybinding
            )
        };
    }

    return {
        message: localize(
            {
                key: 'emptyTextEditorHintWithoutInlineChat',
                comment: [
                    'Preserve double-square brackets and their order',
                    'language refers to a programming language'
                ]
            },
            "[[Select a language]] ({0}) to get started. Start typing to dismiss or [[don't show]] this again.",
            languageKeybinding ?? ''
        ).replaceAll(' ()', ''),
        ariaLabel: localize(
            'defaultHintAriaLabelWithoutInlineChat',
            'Execute {0} to select a language and get started. Start typing to dismiss.',
            languageKeybinding
        )
    };
}
