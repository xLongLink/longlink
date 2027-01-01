/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $, addDisposableListener, append, clearNode, EventHelper, EventType } from '@vswork/core/browser/dom.js';
import { StandardKeyboardEvent } from '@vswork/core/browser/keyboardEvent.js';
import { ActionBar, ActionsOrientation } from '@vswork/ui/base/actionbar/actionbar.js';
import { status } from '@vswork/ui/base/aria/aria.js';
import { renderIcon } from '@vswork/ui/base/iconLabel/iconLabels.js';
import {
    Action,
    IAction,
    Separator,
    WorkbenchActionExecutedClassification,
    WorkbenchActionExecutedEvent
} from '@vswork/core/common/actions.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { isCancellationError } from '@vswork/core/common/errors.js';
import { Event } from '@vswork/core/common/event.js';
import { KeyCode, KeyMod } from '@vswork/core/common/keyCodes.js';
import { Disposable, DisposableStore } from '@vswork/core/common/lifecycle.js';
import { ThemeIcon } from '@vswork/core/common/themables.js';
import { localize } from '@vswork/core/nls.js';
import { ICodeEditor, IOverlayWidget, IOverlayWidgetPosition } from '@vswork/editor/browser/editorBrowser.js';
import { EditorOption } from '@vswork/editor/common/config/editorOptions.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IHoverService } from '@vswork/platform/hover/browser/hover.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';
import { INotificationService } from '@vswork/platform/notification/common/notification.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';

import { WatermarkActionViewItem } from '@/vs/workbench/browser/parts/editor/editorGroupWatermark.js';
import { ChangeLanguageAction } from '@/vs/workbench/browser/parts/editor/editorStatus.js';
import { IEditorResolverService } from '@/vs/workbench/services/editor/common/editorResolverService.js';
import { IUntitledDocumentTelemetryService } from '@/vs/workbench/services/untitled/common/untitledDocumentTelemetry.js';
import { AccessibilityVerbositySettingId } from '@/vs/workbench/contrib/accessibility/browser/accessibilityConfiguration.js';
import { EmptyEditorHintReopener, markdownEditorId } from '@/vs/workbench/contrib/codeEditor/browser/emptyTextEditorHint/emptyEditorHintReopen.js';
import {
    EmptyEditorHintAction,
    EmptyEditorHintVariant,
    logEmptyEditorHintEvent
} from '@/vs/workbench/contrib/codeEditor/browser/emptyTextEditorHint/emptyTextEditorHintTelemetry.js';

export const emptyEditorHintActionsSetting = 'workbench.editor.experimental.emptyEditorHintActions';

interface IEmptyEditorHintActionEntry {
    readonly action: EmptyEditorHintAction;
    readonly label: string;
    readonly icon: ThemeIcon;
    /** The command whose keybinding is shown next to the label. */
    readonly keybindingCommandId?: string;
    readonly run: () => Promise<unknown>;
    /** Makes the row a split button whose dropdown shows the Reopen Editor With picker. */
    readonly hasEditorPicker?: boolean;
}

export interface IEmptyEditorHintActionsWidgetOptions {
    /** Hides the hint for this editor only. */
    readonly close: () => void;
    /** Hides the hint everywhere (sets `workbench.editor.empty.hint` to `hidden`). */
    readonly dontShowAgain: () => void;
    /** The list no longer fits into the editor (after a resize or when its rows changed), see `requiredSize`. */
    readonly doesNotFit: () => void;
}

/** The size of the editor's content area (without the vertical scrollbar), in pixels. */
export interface IEmptyEditorHintActionsSize {
    readonly width: number;
    readonly height: number;
}

/**
 * The experimental empty editor hint: a list of actions for a new untitled file, rendered like the
 * empty editor group watermark, in the top quarter of the editor. It overlays the editor, so the
 * cursor stays on line 1 and typing dismisses the hint.
 */
export class EmptyEditorHintActionsWidget extends Disposable implements IOverlayWidget {
    private static readonly ID = 'editor.widget.emptyHintActions';

    private readonly _domNode = $('.empty-editor-hint-actions');
    private readonly _rows = append(this._domNode, $('.empty-editor-hint-actions-rows'));
    private readonly _rowsDisposables = this._register(new DisposableStore());
    private _ariaLabel = '';
    private _top = 0;
    private _requiredSize: IEmptyEditorHintActionsSize | undefined;
    private readonly _reopener: EmptyEditorHintReopener;

    readonly variant: EmptyEditorHintVariant = 'actions';

    private static readonly _preferredWidth = 336;
    /** Narrower than this, the classic hint is shown instead. */
    private static readonly _minWidth = 220;
    /** The space kept free on each side of the list. */
    private static readonly _margin = 8;

    constructor(
        private readonly _editor: ICodeEditor,
        private readonly _options: IEmptyEditorHintActionsWidgetOptions,
        @ICommandService private readonly _commandService: ICommandService,
        @IConfigurationService
        private readonly _configurationService: IConfigurationService,
        @IKeybindingService private readonly _keybindingService: IKeybindingService,
        @IEditorResolverService
        private readonly _editorResolverService: IEditorResolverService,
        @ITelemetryService private readonly _telemetryService: ITelemetryService,
        @IUntitledDocumentTelemetryService
        private readonly _untitledDocumentTelemetryService: IUntitledDocumentTelemetryService,
        @INotificationService
        private readonly _notificationService: INotificationService,
        @IHoverService private readonly _hoverService: IHoverService,
        @IInstantiationService
        private readonly _instantiationService: IInstantiationService
    ) {
        super();

        this._reopener = this._instantiationService.createInstance(EmptyEditorHintReopener, this._editor);

        this._renderFooter();
        this._renderRows();

        this._register(
            Event.any(
                this._keybindingService.onDidUpdateKeybindings,
                this._editorResolverService.onDidChangeEditorRegistrations,
                // The editors that can open the file depend on its language
                this._editor.onDidChangeModelLanguage
            )(() => {
                this._renderRows();
                this._layoutAndNotifyFit();
            })
        );

        this._register(
            addDisposableListener(this._domNode, EventType.KEY_DOWN, (e) => {
                if (new StandardKeyboardEvent(e).equals(KeyCode.Escape)) {
                    e.preventDefault();
                    e.stopPropagation();
                    this.close('closeEscape');
                }
            })
        );

        const onDidFocusEditorText = Event.debounce(this._editor.onDidFocusEditorText, () => undefined, 500);
        this._register(
            onDidFocusEditorText(() => {
                if (
                    this._editor.hasTextFocus() &&
                    this._configurationService.getValue(AccessibilityVerbositySettingId.EmptyEditorHint)
                ) {
                    status(this._ariaLabel);
                }
            })
        );

        this._register(this._editor.onDidLayoutChange(() => this._layoutAndNotifyFit()));
        this._editor.addOverlayWidget(this);
        this.layout();
        if (this.fits) {
            this._logEvent('shown');
        }
    }

    private _layoutAndNotifyFit(): void {
        this.layout();
        if (!this.fits) {
            this._options.doesNotFit();
        }
    }

    override dispose(): void {
        this._editor.removeOverlayWidget(this);
        super.dispose();
    }

    /**
     * Hides the hint for this editor, via the dismiss link or Escape.
     */
    close(action: 'close' | 'closeEscape'): void {
        this._logEvent('action', action);
        this._editor.focus();
        this._options.close();
    }

    getId(): string {
        return EmptyEditorHintActionsWidget.ID;
    }

    getDomNode(): HTMLElement {
        return this._domNode;
    }

    getPosition(): IOverlayWidgetPosition | null {
        const layoutInfo = this._editor.getLayoutInfo();
        // `left` is the center: the widget centers itself with a CSS transform
        const left = Math.round((layoutInfo.width - layoutInfo.verticalScrollbarWidth) / 2);
        return { preference: { top: this._top, left } };
    }

    /**
     * Whether the list of actions fits into the editor at its current size. If not, `requiredSize` tells
     * how large the editor has to be, so that the classic hint can be shown until it is.
     */
    get fits(): boolean {
        return this._requiredSize === undefined;
    }

    get requiredSize(): IEmptyEditorHintActionsSize | undefined {
        return this._requiredSize;
    }

    /**
     * Fits the list into the editor: it shrinks to the available width and moves up from the top quarter
     * when the editor is short, but always keeps line 1 (where the cursor blinks) visible above it.
     */
    layout(): void {
        const layoutInfo = this._editor.getLayoutInfo();
        const lineHeight = this._editor.getOption(EditorOption.lineHeight);
        const availableWidth =
            layoutInfo.width - layoutInfo.verticalScrollbarWidth - 2 * EmptyEditorHintActionsWidget._margin;
        this._domNode.style.width = `${Math.max(EmptyEditorHintActionsWidget._minWidth, Math.min(EmptyEditorHintActionsWidget._preferredWidth, availableWidth))}px`;

        const contentHeight = this._domNode.offsetHeight;
        const minTop = 3 * lineHeight;
        this._top = Math.max(minTop, Math.min(Math.round(layoutInfo.height / 4), layoutInfo.height - contentHeight));
        const fits =
            layoutInfo.height === 0 ||
            contentHeight === 0 || // not laid out yet
            (availableWidth >= EmptyEditorHintActionsWidget._minWidth &&
                this._top + contentHeight <= layoutInfo.height);
        this._requiredSize = fits
            ? undefined
            : {
                  width: EmptyEditorHintActionsWidget._minWidth + 2 * EmptyEditorHintActionsWidget._margin,
                  height: minTop + contentHeight
              };
        this._editor.layoutOverlayWidget(this);
    }

    /**
     * The visible entries, in groups that are separated by a divider.
     */
    private _getEntryGroups(): IEmptyEditorHintActionEntry[][] {
        const primaryEditor = this._reopener.getPrimaryEditor();
        const openWithAnotherEditor: IEmptyEditorHintActionEntry = {
            action: 'openWith',
            label: localize('emptyEditorHintActions.openWith', 'Open With Another Editor...'),
            icon: Codicon.files,
            run: () => this._reopener.showEditorPicker()
        };

        return [
            [
                {
                    action: 'selectLanguage',
                    label: localize('emptyEditorHintActions.selectLanguage', 'Select a Language'),
                    icon: Codicon.json,
                    keybindingCommandId: ChangeLanguageAction.ID,
                    run: async () => {
                        await this._runCommand(ChangeLanguageAction.ID);
                        this._editor.focus();
                    }
                }
            ],
            [
                primaryEditor
                    ? {
                          action: primaryEditor.id === markdownEditorId ? 'openMarkdownEditor' : 'openEditor',
                          label: localize('emptyEditorHintActions.openInEditor', 'Open in {0}', primaryEditor.label),
                          icon: primaryEditor.id === markdownEditorId ? Codicon.markdown : Codicon.files,
                          run: () => this._reopener.reopenWith(primaryEditor.id),
                          hasEditorPicker: true
                      }
                    : openWithAnotherEditor
            ]
        ];
    }

    private _renderRows(): void {
        clearNode(this._rows);
        this._rowsDisposables.clear();

        const groups = this._getEntryGroups();

        const entriesById = new Map<string, IEmptyEditorHintActionEntry>();
        const actionBar = this._rowsDisposables.add(
            new ActionBar(this._rows, {
                orientation: ActionsOrientation.VERTICAL,
                ariaLabel: localize('emptyEditorHintActions.ariaLabel', 'Empty Editor Actions'),
                actionViewItemProvider: (action) => {
                    const entry = entriesById.get(action.id);
                    if (!entry) {
                        return undefined;
                    }
                    if (entry.hasEditorPicker) {
                        return this._instantiationService.createInstance(
                            EmptyEditorHintSplitActionViewItem,
                            action,
                            entry.icon,
                            () => {
                                this._logEvent('action', 'openWith');
                                this._editor.focus();
                                void this._reopener.showEditorPicker();
                            }
                        );
                    }
                    const keybinding = entry.keybindingCommandId
                        ? this._keybindingService.lookupKeybinding(entry.keybindingCommandId)
                        : undefined;
                    return this._instantiationService.createInstance(
                        WatermarkActionViewItem,
                        action,
                        entry.icon,
                        keybinding
                    );
                }
            })
        );
        this._rowsDisposables.add(
            actionBar.onDidRun((e) => {
                if (e.error && !isCancellationError(e.error)) {
                    this._notificationService.error(e.error);
                }
            })
        );

        const toAction = (entry: IEmptyEditorHintActionEntry) => {
            entriesById.set(entry.action, entry);
            return this._rowsDisposables.add(
                new Action(entry.action, entry.label, undefined, true, async () => {
                    this._logEvent('action', entry.action);
                    // The commands work on the active editor, so make this editor the active one first
                    this._editor.focus();
                    await entry.run();
                })
            );
        };
        actionBar.push(Separator.join(...groups.map((group) => group.map(toAction))));

        const labels = groups.flat().map((entry) => {
            const keybinding = entry.keybindingCommandId
                ? this._keybindingService.lookupKeybinding(entry.keybindingCommandId)?.getAriaLabel()
                : undefined;
            return keybinding
                ? localize('emptyEditorHintActions.entryAriaLabel', '{0} ({1})', entry.label, keybinding)
                : entry.label;
        });
        this._ariaLabel = localize(
            'emptyEditorHintActions.hintAriaLabel',
            'Empty editor actions: {0}. Start typing to dismiss. Toggle {1} in settings to disable this hint.',
            labels.join(', '),
            AccessibilityVerbositySettingId.EmptyEditorHint
        );
        this._domNode.setAttribute('aria-label', this._ariaLabel);
    }

    private _renderFooter(): void {
        const footer = append(this._domNode, $('.empty-editor-hint-actions-footer'));
        const dismiss = this._createFooterLink(
            localize('emptyEditorHintActions.dismiss', 'dismiss'),
            localize('emptyEditorHintActions.dismissHover', 'Hide for this editor'),
            () => this.close('close')
        );
        const startTyping = append(footer, $('span'));
        const [before, after] = localize(
            { key: 'emptyEditorHintActions.startTypingToDismiss', comment: ['{0} is the clickable "dismiss" link'] },
            'Start typing to {0}',
            '\0'
        ).split('\0');
        if (before) {
            startTyping.append(before);
        }
        startTyping.append(dismiss);
        if (after) {
            startTyping.append(after);
        }

        append(footer, $('span.empty-editor-hint-actions-footer-separator')).textContent = '\u00b7';
        append(
            footer,
            this._createFooterLink(
                localize('emptyEditorHintActions.dontShowAgain', "Don't Show Again"),
                localize('emptyEditorHintActions.dontShowAgainHover', 'Disable the empty editor hint'),
                () => {
                    this._logEvent('action', 'dontShowAgain');
                    this._editor.focus();
                    this._options.dontShowAgain();
                }
            )
        );
    }

    private _createFooterLink(label: string, hoverContent: string, run: () => void): HTMLElement {
        const link = $('a.empty-editor-hint-actions-footer-link');
        link.setAttribute('role', 'button');
        link.tabIndex = 0;
        link.textContent = label;
        this._register(this._hoverService.setupDelayedHover(link, { content: hoverContent }));
        this._register(
            addDisposableListener(link, EventType.CLICK, (e) => {
                e.preventDefault();
                run();
            })
        );
        this._register(
            addDisposableListener(link, EventType.KEY_DOWN, (e) => {
                const event = new StandardKeyboardEvent(e);
                if (event.equals(KeyCode.Enter) || event.equals(KeyCode.Space)) {
                    event.preventDefault();
                    run();
                }
            })
        );
        return link;
    }

    private async _runCommand(commandId: string, ...args: unknown[]): Promise<void> {
        this._telemetryService.publicLog2<WorkbenchActionExecutedEvent, WorkbenchActionExecutedClassification>(
            'workbenchActionExecuted',
            { id: commandId, from: 'hint' }
        );
        await this._commandService.executeCommand(commandId, ...args);
    }

    private _logEvent(kind: 'shown' | 'action', action?: EmptyEditorHintAction): void {
        logEmptyEditorHintEvent(
            this._telemetryService,
            this._untitledDocumentTelemetryService,
            this._editor.getModel()?.uri,
            'actions',
            kind,
            action
        );
    }
}

/**
 * A watermark row with a dropdown button at its end, e.g. "Open in Markdown Editor" with a picker of all editors.
 * Right Arrow or Alt+Down opens the dropdown from the keyboard.
 */
class EmptyEditorHintSplitActionViewItem extends WatermarkActionViewItem {
    constructor(
        action: IAction,
        icon: ThemeIcon,
        private readonly _showPicker: () => void,
        @IHoverService private readonly _dropdownHoverService: IHoverService
    ) {
        super(action, icon, undefined, _dropdownHoverService);
    }

    override render(container: HTMLElement): void {
        super.render(container);
        container.classList.add('empty-editor-hint-actions-split');

        const dropdown = append(container, $('a.empty-editor-hint-actions-dropdown'));
        dropdown.setAttribute('role', 'button');
        dropdown.setAttribute('aria-haspopup', 'dialog');
        const label = localize('emptyEditorHintActions.otherEditors', 'Open With Another Editor...');
        dropdown.setAttribute('aria-label', label);
        append(dropdown, renderIcon(Codicon.chevronDown)).setAttribute('aria-hidden', 'true');
        this._register(this._dropdownHoverService.setupDelayedHover(dropdown, { content: label }));

        this._register(addDisposableListener(dropdown, EventType.MOUSE_DOWN, (e) => EventHelper.stop(e, true)));
        this._register(
            addDisposableListener(dropdown, EventType.CLICK, (e) => {
                EventHelper.stop(e, true);
                this._showPicker();
            })
        );
        if (this.element) {
            this._register(
                addDisposableListener(this.element, EventType.KEY_DOWN, (e) => {
                    const event = new StandardKeyboardEvent(e);
                    if (event.equals(KeyCode.RightArrow) || event.equals(KeyMod.Alt | KeyCode.DownArrow)) {
                        event.preventDefault();
                        event.stopPropagation();
                        this._showPicker();
                    }
                })
            );
        }
    }
}
