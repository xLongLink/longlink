/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '@/vs/base/browser/dom.js';
import { IActionBarOptions } from '@/ui/base/actionbar/actionbar.js';
import { SelectActionViewItem } from '@/ui/base/actionbar/actionViewItems.js';
import { ISelectOptionItem } from '@/ui/base/selectBox/selectBox.js';
import { Action, ActionRunner, IAction } from '@/vs/base/common/actions.js';
import { asPromise } from '@/vs/base/common/async.js';
import { Codicon } from '@/vs/base/common/codicons.js';
import { Color } from '@/vs/base/common/color.js';
import { Event } from '@/vs/base/common/event.js';
import { Iterable } from '@/vs/base/common/iterator.js';
import { basename } from '@/vs/base/common/resources.js';
import { ThemeIcon } from '@/vs/base/common/themables.js';
import * as nls from '@/vs/nls.js';
import { ICodeEditor } from '@/vs/editor/browser/editorBrowser.js';
import { EditorAction } from '@/vs/editor/browser/editorExtensions.js';
import { EmbeddedDiffEditorWidget } from '@/ui/editor/widget/diffEditor/embeddedDiffEditorWidget.js';
import { EditorOption, IDiffEditorOptions } from '@/vs/editor/common/config/editorOptions.js';
import { Position } from '@/vs/editor/common/core/position.js';
import { Range } from '@/vs/editor/common/core/range.js';
import { IChange } from '@/vs/editor/common/diff/legacyLinesDiffComputer.js';
import { ScrollType } from '@/vs/editor/common/editorCommon.js';
import {
    peekViewBorder,
    peekViewTitleBackground,
    peekViewTitleForeground,
    peekViewTitleInfoForeground,
    PeekViewWidget
} from '@/ui/editor/peekView/peekView.js';
import { getFlatActionBarActions } from '@/ui/base/actions/menuEntryActionViewItem.js';
import { IMenu, IMenuService, MenuId, MenuItemAction } from '@/vs/platform/actions/common/actions.js';
import { IConfigurationService } from '@/vs/platform/configuration/common/configuration.js';
import { IContextKeyService } from '@/vs/platform/contextkey/common/contextkey.js';
import { IContextViewService } from '@/vs/platform/contextview/browser/contextView.js';
import { IInstantiationService } from '@/vs/platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '@/vs/platform/keybinding/common/keybinding.js';
import { defaultSelectBoxStyles } from '@/vs/platform/theme/browser/defaultStyles.js';
import { editorBackground } from '@/vs/platform/theme/common/colorRegistry.js';
import { gotoNextLocation, gotoPreviousLocation } from '@/vs/platform/theme/common/iconRegistry.js';
import { IColorTheme, IThemeService } from '@/vs/platform/theme/common/themeService.js';
import { hasNativeContextMenu } from '@/vs/platform/window/common/window.js';

import { getChangeHeight, getChangeType, getChangeTypeColor, getModifiedEndLineNumber, IQuickDiffService, QuickDiff } from '@/vs/workbench/contrib/scm/common/quickDiff.js';
import { QuickDiffModel } from '@/vs/workbench/contrib/scm/browser/quickDiffModel.js';

export interface IQuickDiffSelectItem extends ISelectOptionItem {
    providerId: string;
}

export class QuickDiffPickerViewItem extends SelectActionViewItem<IQuickDiffSelectItem> {
    private optionsItems: IQuickDiffSelectItem[] = [];

    constructor(
        action: IAction,
        @IContextViewService contextViewService: IContextViewService,
        @IThemeService themeService: IThemeService,
        @IConfigurationService configurationService: IConfigurationService
    ) {
        const styles = { ...defaultSelectBoxStyles };
        const theme = themeService.getColorTheme();
        const editorBackgroundColor = theme.getColor(editorBackground);
        const peekTitleColor = theme.getColor(peekViewTitleBackground);
        const opaqueTitleColor = peekTitleColor?.makeOpaque(editorBackgroundColor!) ?? editorBackgroundColor!;
        styles.selectBackground = opaqueTitleColor.lighten(0.6).toString();
        super(null, action, [], 0, contextViewService, styles, {
            ariaLabel: nls.localize('remotes', 'Switch quick diff base'),
            useCustomDrawn: !hasNativeContextMenu(configurationService)
        });
    }

    public setSelection(quickDiffs: QuickDiff[], providerId: string) {
        this.optionsItems = quickDiffs.map((quickDiff) => ({ providerId: quickDiff.id, text: quickDiff.label }));
        const index = this.optionsItems.findIndex((item) => item.providerId === providerId);
        this.setOptions(this.optionsItems, index);
    }

    protected override getActionContext(_: string, index: number): IQuickDiffSelectItem {
        return this.optionsItems[index];
    }

    override render(container: HTMLElement): void {
        super.render(container);
        this.setFocusable(true);
    }
}

export class QuickDiffPickerBaseAction extends Action {
    public static readonly ID = 'quickDiff.base.switch';
    public static readonly LABEL = nls.localize('quickDiff.base.switch', 'Switch Quick Diff Base');

    constructor(private readonly callback: (event?: IQuickDiffSelectItem) => void) {
        super(QuickDiffPickerBaseAction.ID, QuickDiffPickerBaseAction.LABEL, undefined, undefined);
    }

    override run(event?: IQuickDiffSelectItem): Promise<void> {
        return asPromise(() => this.callback(event));
    }
}

class QuickDiffWidgetActionRunner extends ActionRunner {
    protected override runAction(action: IAction, context: unknown[]): Promise<void> {
        if (action instanceof MenuItemAction) {
            return action.run(...context);
        }

        return super.runAction(action, context);
    }
}

class QuickDiffWidgetEditorAction extends Action {
    private editor: ICodeEditor;
    private action: EditorAction;
    private instantiationService: IInstantiationService;

    constructor(
        editor: ICodeEditor,
        action: EditorAction,
        cssClass: string,
        @IKeybindingService keybindingService: IKeybindingService,
        @IInstantiationService instantiationService: IInstantiationService
    ) {
        const label = keybindingService.appendKeybinding(action.label, action.id);

        super(action.id, label, cssClass);

        this.instantiationService = instantiationService;
        this.action = action;
        this.editor = editor;
    }

    override run(): Promise<void> {
        return Promise.resolve(
            this.instantiationService.invokeFunction((accessor) => this.action.run(accessor, this.editor, null))
        );
    }
}

export class QuickDiffWidget extends PeekViewWidget {
    private diffEditor!: EmbeddedDiffEditorWidget;
    private title: string;
    private menu: IMenu | undefined;
    private _index: number = 0;
    private _providerId: string = '';
    private change: IChange | undefined;
    private height: number | undefined = undefined;
    private dropdown: QuickDiffPickerViewItem | undefined;
    private dropdownContainer: HTMLElement | undefined;

    constructor(
        editor: ICodeEditor,
        private model: QuickDiffModel,
        private readonly navigation: { previous: EditorAction; next: EditorAction },
        @IThemeService private readonly themeService: IThemeService,
        @IInstantiationService instantiationService: IInstantiationService,
        @IMenuService private readonly menuService: IMenuService,
        @IContextKeyService private readonly contextKeyService: IContextKeyService,
        @IQuickDiffService private readonly quickDiffService: IQuickDiffService
    ) {
        super(
            editor,
            { isResizeable: true, frameWidth: 1, keepEditorSelection: true, className: 'dirty-diff' },
            instantiationService
        );

        this._disposables.add(themeService.onDidColorThemeChange(this._applyTheme.bind(this)));
        this._applyTheme(themeService.getColorTheme());

        this.create();
        if (editor.hasModel()) {
            this.title = basename(editor.getModel().uri);
        } else {
            this.title = '';
        }
        this.setTitle(this.title);
    }

    get providerId(): string {
        return this._providerId;
    }

    get index(): number {
        return this._index;
    }

    get visibleRange(): Range | undefined {
        const visibleRanges = this.diffEditor.getModifiedEditor().getVisibleRanges();
        return visibleRanges.length >= 0 ? visibleRanges[0] : undefined;
    }

    showChange(index: number, usePosition: boolean = true): void {
        const labeledChange = this.model.changes[index];
        const change = labeledChange.change;
        this._index = index;
        this.contextKeyService.createKey('originalResource', this.model.changes[index].original.toString());
        this.contextKeyService.createKey('originalResourceScheme', this.model.changes[index].original.scheme);
        this.updateActions();

        this.change = change;
        this._providerId = labeledChange.providerId;

        if (Iterable.isEmpty(this.model.originalTextModels)) {
            return;
        }

        const onFirstDiffUpdate = Event.once(this.diffEditor.onDidUpdateDiff);

        // TODO@joao TODO@alex need this setTimeout probably because the
        // non-side-by-side diff still hasn't created the view zones
        onFirstDiffUpdate(() => setTimeout(() => this.revealChange(change), 0));

        const diffEditorModel = this.model.getDiffEditorModel(labeledChange.original);
        if (!diffEditorModel) {
            return;
        }
        this.diffEditor.setModel(diffEditorModel);

        const position = new Position(getModifiedEndLineNumber(change), 1);

        const lineHeight = this.editor.getOption(EditorOption.lineHeight);
        const editorHeight = this.editor.getLayoutInfo().height;
        const editorHeightInLines = Math.floor(editorHeight / lineHeight);
        const height = Math.min(
            getChangeHeight(change) + 2 /* arrow, frame, header */ + 6 /* 3 lines above/below the change */,
            Math.floor(editorHeightInLines / 3)
        );

        this.renderTitle();
        this.updateDropdown();

        const changeType = getChangeType(change);
        const changeTypeColor = getChangeTypeColor(this.themeService.getColorTheme(), changeType);
        this.style({ frameColor: changeTypeColor, arrowColor: changeTypeColor });

        const providerSpecificChanges: IChange[] = [];
        let contextIndex = index;
        for (const change of this.model.changes) {
            if (change.providerId === this.model.changes[this._index].providerId) {
                providerSpecificChanges.push(change.change);
                if (labeledChange === change) {
                    contextIndex = providerSpecificChanges.length - 1;
                }
            }
        }
        this._actionbarWidget!.context = [diffEditorModel.modified.uri, providerSpecificChanges, contextIndex];
        if (usePosition) {
            // In order to account for the 1px border-top of the content element we
            // have to add 1px. The pixel value needs to be expressed as a fraction
            // of the line height.
            this.show(position, height + 1 / lineHeight);
            this.editor.setPosition(position);
            this.editor.focus();
        }
    }

    private renderTitle(): void {
        const providerChanges = this.model.quickDiffChanges.get(this._providerId)!;
        const providerIndex = providerChanges.indexOf(this._index);

        let detail: string;
        if (!this.shouldUseDropdown()) {
            const label = this.model.quickDiffs.find((quickDiff) => quickDiff.id === this._providerId)?.label ?? '';

            detail =
                this.model.changes.length > 1
                    ? nls.localize(
                          'changes',
                          '{0} - {1} of {2} changes',
                          label,
                          providerIndex + 1,
                          providerChanges.length
                      )
                    : nls.localize(
                          'change',
                          '{0} - {1} of {2} change',
                          label,
                          providerIndex + 1,
                          providerChanges.length
                      );
            this.dropdownContainer!.style.display = 'none';
        } else {
            detail =
                this.model.changes.length > 1
                    ? nls.localize('multiChanges', '{0} of {1} changes', providerIndex + 1, providerChanges.length)
                    : nls.localize('multiChange', '{0} of {1} change', providerIndex + 1, providerChanges.length);
            this.dropdownContainer!.style.display = 'inherit';
        }

        this.setTitle(this.title, detail);
    }

    private switchQuickDiff(event?: IQuickDiffSelectItem) {
        const newProviderId = event?.providerId;
        if (newProviderId === this.model.changes[this._index].providerId) {
            return;
        }
        let closestGreaterIndex = this._index < this.model.changes.length - 1 ? this._index + 1 : 0;
        for (let i = closestGreaterIndex; i !== this._index; i < this.model.changes.length - 1 ? i++ : (i = 0)) {
            if (this.model.changes[i].providerId === newProviderId) {
                closestGreaterIndex = i;
                break;
            }
        }
        let closestLesserIndex = this._index > 0 ? this._index - 1 : this.model.changes.length - 1;
        for (let i = closestLesserIndex; i !== this._index; i > 0 ? i-- : (i = this.model.changes.length - 1)) {
            if (this.model.changes[i].providerId === newProviderId) {
                closestLesserIndex = i;
                break;
            }
        }
        const closestIndex =
            Math.abs(
                this.model.changes[closestGreaterIndex].change.modifiedEndLineNumber -
                    this.model.changes[this._index].change.modifiedEndLineNumber
            ) <
            Math.abs(
                this.model.changes[closestLesserIndex].change.modifiedEndLineNumber -
                    this.model.changes[this._index].change.modifiedEndLineNumber
            )
                ? closestGreaterIndex
                : closestLesserIndex;
        this.showChange(closestIndex, false);
    }

    private shouldUseDropdown(): boolean {
        const quickDiffs = this.getQuickDiffsContainingChange();
        return quickDiffs.length > 1;
    }

    private updateActions(): void {
        if (!this._actionbarWidget) {
            return;
        }
        const previous = this.instantiationService.createInstance(
            QuickDiffWidgetEditorAction,
            this.editor,
            this.navigation.previous,
            ThemeIcon.asClassName(gotoPreviousLocation)
        );
        const next = this.instantiationService.createInstance(
            QuickDiffWidgetEditorAction,
            this.editor,
            this.navigation.next,
            ThemeIcon.asClassName(gotoNextLocation)
        );

        this._disposables.add(previous);
        this._disposables.add(next);

        if (this.menu) {
            this.menu.dispose();
        }
        this.menu = this.menuService.createMenu(MenuId.SCMChangeContext, this.contextKeyService);
        const actions = getFlatActionBarActions(this.menu.getActions({ shouldForwardArgs: true }));
        this._actionbarWidget.clear();
        this._actionbarWidget.push(actions.reverse(), { label: false, icon: true });
        this._actionbarWidget.push([next, previous], { label: false, icon: true });
        this._actionbarWidget.push(
            this._disposables.add(
                new Action(
                    'peekview.close',
                    nls.localize('label.close', 'Close'),
                    ThemeIcon.asClassName(Codicon.close),
                    true,
                    () => this.dispose()
                )
            ),
            { label: false, icon: true }
        );
    }

    private updateDropdown(): void {
        const quickDiffs = this.getQuickDiffsContainingChange();
        this.dropdown?.setSelection(quickDiffs, this._providerId);
    }

    private getQuickDiffsContainingChange(): QuickDiff[] {
        const change = this.model.changes[this._index];

        const quickDiffsWithChange = this.model.changes
            .filter((c) => change.change2.modified.intersectsOrTouches(c.change2.modified))
            .map((c) => c.providerId);

        return this.model.quickDiffs.filter(
            (quickDiff) =>
                quickDiffsWithChange.includes(quickDiff.id) &&
                this.quickDiffService.isQuickDiffProviderVisible(quickDiff.id)
        );
    }

    protected override _fillHead(container: HTMLElement): void {
        super._fillHead(container, true);

        // Render an empty picker which will be populated later
        const action = new QuickDiffPickerBaseAction((event?: IQuickDiffSelectItem) => this.switchQuickDiff(event));
        this._disposables.add(action);

        this.dropdownContainer = dom.prepend(this._titleElement!, dom.$('.dropdown'));
        this.dropdown = this.instantiationService.createInstance(QuickDiffPickerViewItem, action);
        this.dropdown.render(this.dropdownContainer);
    }

    protected override _getActionBarOptions(): IActionBarOptions {
        const actionRunner = new QuickDiffWidgetActionRunner();
        this._disposables.add(actionRunner);

        // close widget on successful action
        this._disposables.add(
            actionRunner.onDidRun((e) => {
                if (!(e.action instanceof QuickDiffWidgetEditorAction) && !e.error) {
                    this.dispose();
                }
            })
        );

        return { ...super._getActionBarOptions(), actionRunner };
    }

    protected _fillBody(container: HTMLElement): void {
        const options: IDiffEditorOptions = {
            diffAlgorithm: 'advanced-wasm',
            fixedOverflowWidgets: true,
            ignoreTrimWhitespace: false,
            minimap: { enabled: false },
            readOnly: false,
            renderGutterMenu: false,
            renderIndicators: false,
            renderOverviewRuler: false,
            renderSideBySide: false,
            scrollbar: { horizontal: 'auto', useShadows: true, verticalHasArrows: false, horizontalHasArrows: false },
            scrollBeyondLastLine: false,
            stickyScroll: { enabled: false }
        };

        this.diffEditor = this.instantiationService.createInstance(
            EmbeddedDiffEditorWidget,
            container,
            options,
            {},
            this.editor
        );
        this._disposables.add(this.diffEditor);
    }

    protected override _onWidth(width: number): void {
        if (typeof this.height === 'undefined') {
            return;
        }

        this.diffEditor.layout({ height: this.height, width });
    }

    protected override _doLayoutBody(height: number, width: number): void {
        super._doLayoutBody(height, width);
        this.diffEditor.layout({ height, width });

        if (typeof this.height === 'undefined' && this.change) {
            this.revealChange(this.change);
        }

        this.height = height;
    }

    private revealChange(change: IChange): void {
        let start: number;
        let end: number;

        if (change.modifiedEndLineNumber === 0) {
            // deletion
            start = change.modifiedStartLineNumber;
            end = change.modifiedStartLineNumber + 1;
        } else if (change.originalEndLineNumber > 0) {
            // modification
            start = change.modifiedStartLineNumber - 1;
            end = change.modifiedEndLineNumber + 1;
        } else {
            // insertion
            start = change.modifiedStartLineNumber;
            end = change.modifiedEndLineNumber;
        }

        this.diffEditor.revealLinesInCenter(start, end, ScrollType.Immediate);

        // Place the cursor of the embedded editor on the change so that
        // moving focus into the widget keeps the change in view
        this.diffEditor.getModifiedEditor().setPosition(new Position(Math.max(1, change.modifiedStartLineNumber), 1));
    }

    private _applyTheme(theme: IColorTheme) {
        const borderColor = theme.getColor(peekViewBorder) || Color.transparent;
        this.style({
            arrowColor: borderColor,
            frameColor: borderColor,
            headerBackgroundColor: theme.getColor(peekViewTitleBackground) || Color.transparent,
            primaryHeadingColor: theme.getColor(peekViewTitleForeground),
            secondaryHeadingColor: theme.getColor(peekViewTitleInfoForeground)
        });
    }

    protected override revealRange(range: Range) {
        this.editor.revealLineInCenterIfOutsideViewport(range.endLineNumber, ScrollType.Smooth);
    }

    override hasFocus(): boolean {
        return this.diffEditor.hasTextFocus();
    }

    toggleFocus(): void {
        if (this.diffEditor.hasTextFocus()) {
            this.editor.focus();
        } else {
            this.diffEditor.focus();
        }
    }

    override dispose() {
        this.dropdown?.dispose();
        this.menu?.dispose();
        super.dispose();
    }
}
