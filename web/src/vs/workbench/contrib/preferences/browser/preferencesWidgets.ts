/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as DOM from '@vswork/core/browser/dom.js';
import { StandardKeyboardEvent } from '@vswork/core/browser/keyboardEvent.js';
import { ActionBar, ActionsOrientation } from '@vswork/ui/base/actionbar/actionbar.js';
import { BaseActionViewItem, IActionViewItemOptions } from '@vswork/ui/base/actionbar/actionViewItems.js';
import type { IManagedHover } from '@vswork/ui/base/hover/hover.js';
import { getDefaultHoverDelegate } from '@vswork/ui/base/hover/hoverDelegateFactory.js';
import { HistoryInputBox, IHistoryInputOptions } from '@vswork/ui/base/inputbox/inputBox.js';
import { Widget } from '@vswork/ui/base/widget.js';
import { Action, IAction } from '@vswork/core/common/actions.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { MarkdownString } from '@vswork/core/common/htmlContent.js';
import { KeyCode } from '@vswork/core/common/keyCodes.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { Schemas } from '@vswork/core/common/network.js';
import { isEqual } from '@vswork/core/common/resources.js';
import { ThemeIcon } from '@vswork/core/common/themables.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize } from '@vswork/core/nls.js';
import { ICodeEditor, IEditorMouseEvent, MouseTargetType } from '@vswork/editor/browser/editorBrowser.js';
import { IEditorDecorationsCollection } from '@vswork/editor/common/editorCommon.js';
import { ILanguageService } from '@vswork/editor/common/languages/language.js';
import { IModelDeltaDecoration, TrackedRangeStickiness } from '@vswork/editor/common/model.js';
import { ConfigurationTarget } from '@vswork/platform/configuration/common/configuration.js';
import { IContextKey, IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IContextMenuService, IContextViewService } from '@vswork/platform/contextview/browser/contextView.js';
import { ContextScopedHistoryInputBox } from '@vswork/platform/history/browser/contextScopedHistoryWidget.js';
import { showHistoryKeybindingHint } from '@vswork/platform/history/browser/historyWidgetKeybindingHint.js';
import { IHoverService } from '@vswork/platform/hover/browser/hover.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';
import { ILabelService } from '@vswork/platform/label/common/label.js';
import {
    asCssVariable,
    badgeBackground,
    badgeForeground,
    contrastBorder
} from '@vswork/platform/theme/common/colorRegistry.js';
import {
    isWorkspaceFolder,
    IWorkspaceContextService,
    IWorkspaceFolder,
    WorkbenchState
} from '@vswork/platform/workspace/common/workspace.js';

import { IWorkbenchConfigurationService } from '@/vs/workbench/services/configuration/common/configuration.js';
import { IWorkbenchEnvironmentService } from '@/vs/workbench/services/environment/common/environmentService.js';
import { settingsEditIcon, settingsScopeDropDownIcon } from '@/vs/workbench/contrib/preferences/browser/preferencesIcons.js';

export class FolderSettingsActionViewItem extends BaseActionViewItem {
    private _folder: IWorkspaceFolder | null;
    private _folderSettingCounts = new Map<string, number>();

    private container!: HTMLElement;
    private anchorElement!: HTMLElement;
    private anchorElementHover!: IManagedHover;
    private labelElement!: HTMLElement;
    private detailsElement!: HTMLElement;
    private dropDownElement!: HTMLElement;

    constructor(
        action: IAction,
        @IWorkspaceContextService
        private readonly contextService: IWorkspaceContextService,
        @IContextMenuService
        private readonly contextMenuService: IContextMenuService,
        @IHoverService private readonly hoverService: IHoverService
    ) {
        super(null, action);
        const workspace = this.contextService.getWorkspace();
        this._folder = workspace.folders.length === 1 ? workspace.folders[0] : null;
        this._register(this.contextService.onDidChangeWorkspaceFolders(() => this.onWorkspaceFoldersChanged()));
    }

    get folder(): IWorkspaceFolder | null {
        return this._folder;
    }

    set folder(folder: IWorkspaceFolder | null) {
        this._folder = folder;
        this.update();
    }

    setCount(settingsTarget: URI, count: number): void {
        const workspaceFolder = this.contextService.getWorkspaceFolder(settingsTarget);
        if (!workspaceFolder) {
            throw new Error('unknown folder');
        }
        const folder = workspaceFolder.uri;
        this._folderSettingCounts.set(folder.toString(), count);
        this.update();
    }

    override render(container: HTMLElement): void {
        this.element = container;

        this.container = container;
        this.labelElement = DOM.$('.action-title');
        this.detailsElement = DOM.$('.action-details');
        this.dropDownElement = DOM.$('.dropdown-icon.hide' + ThemeIcon.asCSSSelector(settingsScopeDropDownIcon));
        this.anchorElement = DOM.$(
            'a.action-label.folder-settings',
            { role: 'button', 'aria-haspopup': 'true', tabindex: '0' },
            this.labelElement,
            this.detailsElement,
            this.dropDownElement
        );
        this.anchorElementHover = this._register(
            this.hoverService.setupManagedHover(getDefaultHoverDelegate('mouse'), this.anchorElement, '')
        );
        this._register(
            DOM.addDisposableListener(this.anchorElement, DOM.EventType.MOUSE_DOWN, (e) => DOM.EventHelper.stop(e))
        );
        this._register(DOM.addDisposableListener(this.anchorElement, DOM.EventType.CLICK, (e) => this.onClick(e)));
        this._register(DOM.addDisposableListener(this.container, DOM.EventType.KEY_UP, (e) => this.onKeyUp(e)));

        DOM.append(this.container, this.anchorElement);

        this.update();
    }

    private onKeyUp(event: KeyboardEvent): void {
        const keyboardEvent = new StandardKeyboardEvent(event);
        switch (keyboardEvent.keyCode) {
            case KeyCode.Enter:
            case KeyCode.Space:
                this.onClick(event);
                break;
        }
    }

    override onClick(event: DOM.EventLike): void {
        DOM.EventHelper.stop(event, true);
        if (!this.folder || this._action.checked) {
            this.showMenu();
        } else {
            this._action.run(this._folder);
        }
    }

    protected override updateEnabled(): void {
        this.update();
    }

    protected override updateChecked(): void {
        this.update();
    }

    private onWorkspaceFoldersChanged(): void {
        const oldFolder = this._folder;
        const workspace = this.contextService.getWorkspace();
        if (oldFolder) {
            this._folder =
                workspace.folders.filter((folder) => isEqual(folder.uri, oldFolder.uri))[0] || workspace.folders[0];
        }
        this._folder = this._folder ? this._folder : workspace.folders.length === 1 ? workspace.folders[0] : null;

        this.update();

        if (this._action.checked) {
            this._action.run(this._folder);
        }
    }

    private update(): void {
        let total = 0;
        this._folderSettingCounts.forEach((n) => (total += n));

        const workspace = this.contextService.getWorkspace();
        if (this._folder) {
            this.labelElement.textContent = this._folder.name;
            Promise.resolve(this.anchorElementHover.update(this._folder.name)).catch(onUnexpectedError);
            const detailsText = this.labelWithCount(this._action.label, total);
            this.detailsElement.textContent = detailsText;
            this.dropDownElement.classList.toggle('hide', workspace.folders.length === 1 || !this._action.checked);
        } else {
            const labelText = this.labelWithCount(this._action.label, total);
            this.labelElement.textContent = labelText;
            this.detailsElement.textContent = '';
            Promise.resolve(this.anchorElementHover.update(this._action.label)).catch(onUnexpectedError);
            this.dropDownElement.classList.remove('hide');
        }

        this.anchorElement.classList.toggle('checked', this._action.checked);
        this.container.classList.toggle('disabled', !this._action.enabled);
    }

    private showMenu(): void {
        this.contextMenuService.showContextMenu({
            getAnchor: () => this.container,
            getActions: () => this.getDropdownMenuActions(),
            getActionViewItem: () => undefined,
            onHide: () => {
                this.anchorElement.blur();
            }
        });
    }

    private getDropdownMenuActions(): IAction[] {
        const actions: IAction[] = [];
        const workspaceFolders = this.contextService.getWorkspace().folders;
        if (this.contextService.getWorkbenchState() === WorkbenchState.WORKSPACE && workspaceFolders.length > 0) {
            actions.push(
                ...workspaceFolders.map((folder, index) => {
                    const folderCount = this._folderSettingCounts.get(folder.uri.toString());
                    return {
                        id: 'folderSettingsTarget' + index,
                        label: this.labelWithCount(folder.name, folderCount),
                        tooltip: this.labelWithCount(folder.name, folderCount),
                        checked: !!this.folder && isEqual(this.folder.uri, folder.uri),
                        enabled: true,
                        class: undefined,
                        run: () => this._action.run(folder)
                    };
                })
            );
        }
        return actions;
    }

    private labelWithCount(label: string, count: number | undefined): string {
        // Append the count if it's >0 and not undefined
        if (count) {
            label += ` (${count})`;
        }

        return label;
    }
}

export type SettingsTarget =
    | ConfigurationTarget.APPLICATION
    | ConfigurationTarget.USER_LOCAL
    | ConfigurationTarget.USER_REMOTE
    | ConfigurationTarget.WORKSPACE
    | ConfigurationTarget.LAYOUT
    | URI;

export interface ISettingsTargetsWidgetOptions {
    userOnly?: boolean;
}

export class SettingsTargetsWidget extends Widget {
    private settingsSwitcherBar!: ActionBar;
    private userLocalSettings!: Action;
    private userRemoteSettings!: Action;
    private workspaceSettings!: Action;
    private folderSettingsAction!: Action;
    private folderSettings!: FolderSettingsActionViewItem;
    private layoutSettings!: Action;
    private options: ISettingsTargetsWidgetOptions;

    private _settingsTarget: SettingsTarget | null = null;

    private readonly _onDidTargetChange = this._register(new Emitter<SettingsTarget>());
    readonly onDidTargetChange: Event<SettingsTarget> = this._onDidTargetChange.event;

    constructor(
        parent: HTMLElement,
        options: ISettingsTargetsWidgetOptions | undefined,
        @IWorkspaceContextService
        private readonly contextService: IWorkspaceContextService,
        @IInstantiationService
        private readonly instantiationService: IInstantiationService,
        @IWorkbenchEnvironmentService
        private readonly environmentService: IWorkbenchEnvironmentService,
        @ILabelService private readonly labelService: ILabelService,
        @ILanguageService private readonly languageService: ILanguageService,
        @IWorkbenchConfigurationService
        private readonly configurationService: IWorkbenchConfigurationService
    ) {
        super();
        this.options = options ?? {};
        this.create(parent);
        if (this.options.userOnly) {
            return;
        }
        this._register(this.contextService.onDidChangeWorkbenchState(() => this.onWorkbenchStateChanged()));
        this._register(this.contextService.onDidChangeWorkspaceFolders(() => this.update()));
        this._register(this.configurationService.onDidChangeLayoutSettings(() => this.onLayoutSettingsChanged()));
    }

    private resetLabels() {
        const remoteAuthority = this.environmentService.remoteAuthority;
        const hostLabel = remoteAuthority && this.labelService.getHostLabel(Schemas.vscodeRemote, remoteAuthority);
        this.userLocalSettings.label = localize('userSettings', 'User');
        this.userRemoteSettings.label = localize('userSettingsRemote', 'Remote') + (hostLabel ? ` [${hostLabel}]` : '');
        this.workspaceSettings.label =
            this.contextService.getWorkspace().name || localize('workspaceSettings', 'Workspace');
        this.folderSettingsAction.label = localize('folderSettings', 'Folder');
        this.layoutSettings.label = this.getLayoutSettingsLabel();
    }

    /**
     * The label of the tab of the settings of the active named layout, which includes its name.
     */
    private getLayoutSettingsLabel(): string {
        const layoutName = this.configurationService.layoutSettings?.name;
        return layoutName
            ? localize(
                  { key: 'layoutSettingsWithName', comment: ['{0} is the name of the active layout'] },
                  'Layout [{0}]',
                  layoutName
              )
            : localize('layoutSettings', 'Layout');
    }

    private create(parent: HTMLElement): void {
        const settingsTabsWidget = DOM.append(parent, DOM.$('.settings-tabs-widget'));
        this.settingsSwitcherBar = this._register(
            new ActionBar(settingsTabsWidget, {
                orientation: ActionsOrientation.HORIZONTAL,
                focusOnlyEnabledItems: true,
                ariaLabel: localize('settingsSwitcherBarAriaLabel', 'Settings Switcher'),
                ariaRole: 'tablist',
                actionViewItemProvider: (action: IAction, _options: IActionViewItemOptions) =>
                    action.id === 'folderSettings' ? this.folderSettings : undefined
            })
        );

        this.userLocalSettings = this._register(
            new Action('userSettings', '', '.settings-tab', true, () =>
                this.updateTarget(ConfigurationTarget.USER_LOCAL)
            )
        );
        this.userLocalSettings.tooltip = localize('userSettings', 'User');

        this.userRemoteSettings = this._register(
            new Action('userSettingsRemote', '', '.settings-tab', true, () =>
                this.updateTarget(ConfigurationTarget.USER_REMOTE)
            )
        );
        const remoteAuthority = this.environmentService.remoteAuthority;
        const hostLabel = remoteAuthority && this.labelService.getHostLabel(Schemas.vscodeRemote, remoteAuthority);
        this.userRemoteSettings.tooltip =
            localize('userSettingsRemote', 'Remote') + (hostLabel ? ` [${hostLabel}]` : '');

        this.workspaceSettings = this._register(
            new Action('workspaceSettings', '', '.settings-tab', false, () =>
                this.updateTarget(ConfigurationTarget.WORKSPACE)
            )
        );

        this.folderSettingsAction = this._register(
            new Action('folderSettings', '', '.settings-tab', false, (folder) => {
                this.updateTarget(isWorkspaceFolder(folder) ? folder.uri : ConfigurationTarget.USER_LOCAL)?.catch(
                    onUnexpectedError
                );
                return Promise.resolve();
            })
        );
        this.folderSettings = this._register(
            this.instantiationService.createInstance(FolderSettingsActionViewItem, this.folderSettingsAction)
        );

        // Shown only while a named layout is active, whose settings take precedence over all other scopes
        this.layoutSettings = this._register(
            new Action('layoutSettings', '', '.settings-tab', false, () =>
                this.updateTarget(ConfigurationTarget.LAYOUT)
            )
        );

        this.resetLabels();
        this.update()?.catch(onUnexpectedError);

        if (this.options.userOnly) {
            this.settingsSwitcherBar.push(this.userLocalSettings);
            this.settingsTarget = ConfigurationTarget.USER_LOCAL;
            return;
        }
        this.settingsSwitcherBar.push([
            this.userLocalSettings,
            this.userRemoteSettings,
            this.workspaceSettings,
            this.folderSettingsAction,
            this.layoutSettings
        ]);
    }

    get settingsTarget(): SettingsTarget | null {
        return this._settingsTarget;
    }

    set settingsTarget(settingsTarget: SettingsTarget | null) {
        this._settingsTarget = this.options.userOnly ? ConfigurationTarget.USER_LOCAL : settingsTarget;
        this.userLocalSettings.checked = ConfigurationTarget.USER_LOCAL === this.settingsTarget;
        this.userRemoteSettings.checked = ConfigurationTarget.USER_REMOTE === this.settingsTarget;
        this.workspaceSettings.checked = ConfigurationTarget.WORKSPACE === this.settingsTarget;
        this.layoutSettings.checked = ConfigurationTarget.LAYOUT === this.settingsTarget;
        if (this.settingsTarget instanceof URI) {
            this.folderSettings.action.checked = true;
            this.folderSettings.folder = this.contextService.getWorkspaceFolder(this.settingsTarget);
        } else {
            this.folderSettings.action.checked = false;
        }
    }

    setResultCount(settingsTarget: SettingsTarget, count: number): void {
        if (settingsTarget === ConfigurationTarget.WORKSPACE) {
            let label = this.contextService.getWorkspace().name ?? localize('workspaceSettings', 'Workspace');
            if (count) {
                label += ` (${count})`;
            }

            this.workspaceSettings.label = label;
        } else if (settingsTarget === ConfigurationTarget.USER_LOCAL) {
            let label = localize('userSettings', 'User');
            if (count) {
                label += ` (${count})`;
            }

            this.userLocalSettings.label = label;
        } else if (settingsTarget === ConfigurationTarget.LAYOUT) {
            let label = this.getLayoutSettingsLabel();
            if (count) {
                label += ` (${count})`;
            }

            this.layoutSettings.label = label;
        } else if (settingsTarget instanceof URI) {
            this.folderSettings.setCount(settingsTarget, count);
        }
    }

    updateLanguageFilterIndicators(filter: string | undefined) {
        this.resetLabels();
        if (filter) {
            const languageToUse = this.languageService.getLanguageName(filter);
            if (languageToUse) {
                const languageSuffix = ` [${languageToUse}]`;
                this.userLocalSettings.label += languageSuffix;
                this.userRemoteSettings.label += languageSuffix;
                this.workspaceSettings.label += languageSuffix;
                this.folderSettingsAction.label += languageSuffix;
            }
        }
    }

    private onWorkbenchStateChanged(): void {
        this.folderSettings.folder = null;
        this.update()?.catch(onUnexpectedError);
        if (
            this.settingsTarget === ConfigurationTarget.WORKSPACE &&
            this.contextService.getWorkbenchState() === WorkbenchState.WORKSPACE
        ) {
            this.updateTarget(ConfigurationTarget.USER_LOCAL)?.catch(onUnexpectedError);
        }
    }

    /**
     * Disables the workspace target while Agents mode is active, moving a workspace target to the user target.
     */

    private onLayoutSettingsChanged(): void {
        // The Layout tab hides once no named layout is active: the focus that it has goes to the User tab
        const layoutTabFocused =
            !this.configurationService.layoutSettings &&
            this.settingsSwitcherBar.isFocused(
                this.settingsSwitcherBar.viewItems.findIndex((item) => item.action === this.layoutSettings)
            );
        this.layoutSettings.label = this.getLayoutSettingsLabel();
        this.update()?.catch(onUnexpectedError);
        if (this.settingsTarget === ConfigurationTarget.LAYOUT && !this.configurationService.layoutSettings) {
            this.updateTarget(ConfigurationTarget.USER_LOCAL)?.catch(onUnexpectedError);
        }
        if (layoutTabFocused) {
            this.settingsSwitcherBar.focus(
                this.settingsSwitcherBar.viewItems.findIndex((item) => item.action === this.userLocalSettings)
            );
        }
    }

    updateTarget(settingsTarget: SettingsTarget): Promise<void> {
        if (this.options.userOnly) {
            return Promise.resolve();
        }
        const isSameTarget =
            this.settingsTarget === settingsTarget ||
            (settingsTarget instanceof URI &&
                this.settingsTarget instanceof URI &&
                isEqual(this.settingsTarget, settingsTarget));

        if (!isSameTarget) {
            this.settingsTarget = settingsTarget;
            this._onDidTargetChange.fire(this.settingsTarget);
        }

        return Promise.resolve(undefined);
    }

    private hasWorkspaceSettings(): boolean {
        return this.contextService.getWorkbenchState() !== WorkbenchState.EMPTY;
    }

    private update(): Promise<void> {
        this.settingsSwitcherBar.domNode.classList.toggle('empty-workbench', !this.hasWorkspaceSettings());
        this.userRemoteSettings.enabled = !!this.environmentService.remoteAuthority;
        this.workspaceSettings.enabled = this.hasWorkspaceSettings();
        this.folderSettings.action.enabled =
            this.contextService.getWorkbenchState() === WorkbenchState.WORKSPACE &&
            this.contextService.getWorkspace().folders.length > 0;
        this.layoutSettings.enabled = !!this.configurationService.layoutSettings;

        this.workspaceSettings.tooltip = localize('workspaceSettings', 'Workspace');
        this.layoutSettings.tooltip = localize(
            'layoutSettingsTooltip',
            'Settings of the active layout {0}. They take precedence over user and workspace settings in this window.',
            this.configurationService.layoutSettings?.name ?? ''
        );
        return Promise.resolve();
    }
}

export interface SearchOptions extends IHistoryInputOptions {
    focusKey?: IContextKey<boolean>;
    showResultCount?: boolean;
    ariaLive?: string;
    ariaLabelledBy?: string;
}

export class SearchWidget extends Widget {
    domNode!: HTMLElement;

    private countElement!: HTMLElement;
    private searchContainer!: HTMLElement;
    inputBox!: HistoryInputBox;
    private controlsDiv!: HTMLElement;

    private readonly _onDidChange: Emitter<string> = this._register(new Emitter<string>());
    public get onDidChange(): Event<string> {
        return this._onDidChange.event;
    }

    private readonly _onFocus: Emitter<void> = this._register(new Emitter<void>());
    public get onFocus(): Event<void> {
        return this._onFocus.event;
    }

    constructor(
        parent: HTMLElement,
        protected options: SearchOptions,
        @IContextViewService
        private readonly contextViewService: IContextViewService,
        @IInstantiationService
        protected instantiationService: IInstantiationService,
        @IContextKeyService private readonly contextKeyService: IContextKeyService,
        @IKeybindingService
        protected readonly keybindingService: IKeybindingService
    ) {
        super();
        this.create(parent);
    }

    private create(parent: HTMLElement) {
        this.domNode = DOM.append(parent, DOM.$('div.settings-header-widget'));
        this.createSearchContainer(DOM.append(this.domNode, DOM.$('div.settings-search-container')));
        this.controlsDiv = DOM.append(this.domNode, DOM.$('div.settings-search-controls'));

        if (this.options.showResultCount) {
            this.countElement = DOM.append(this.controlsDiv, DOM.$('.settings-count-widget'));

            this.countElement.style.backgroundColor = asCssVariable(badgeBackground);
            this.countElement.style.color = asCssVariable(badgeForeground);
            this.countElement.style.border = `1px solid ${asCssVariable(contrastBorder)}`;
        }

        this.inputBox.inputElement.setAttribute('aria-live', this.options.ariaLive || 'off');
        if (this.options.ariaLabelledBy) {
            this.inputBox.inputElement.setAttribute('aria-labelledBy', this.options.ariaLabelledBy);
        }
        const focusTracker = this._register(DOM.trackFocus(this.inputBox.inputElement));
        this._register(focusTracker.onDidFocus(() => this._onFocus.fire()));

        const focusKey = this.options.focusKey;
        if (focusKey) {
            this._register(focusTracker.onDidFocus(() => focusKey.set(true)));
            this._register(focusTracker.onDidBlur(() => focusKey.set(false)));
        }
    }

    private createSearchContainer(searchContainer: HTMLElement) {
        this.searchContainer = searchContainer;
        const searchInput = DOM.append(this.searchContainer, DOM.$('div.settings-search-input'));
        this.inputBox = this._register(this.createInputBox(searchInput));
        this._register(this.inputBox.onDidChange((value) => this._onDidChange.fire(value)));
    }

    protected createInputBox(parent: HTMLElement): HistoryInputBox {
        const showHistoryHint = () => showHistoryKeybindingHint(this.keybindingService);
        return new ContextScopedHistoryInputBox(
            parent,
            this.contextViewService,
            { ...this.options, showHistoryHint },
            this.contextKeyService
        );
    }

    showMessage(message: string): void {
        // Avoid setting the aria-label unnecessarily, the screenreader will read the count every time it's set, since it's aria-live:assertive. #50968
        if (this.countElement && message !== this.countElement.textContent) {
            this.countElement.textContent = message;
            this.inputBox.inputElement.setAttribute('aria-label', message);
            this.inputBox.inputElement.style.paddingRight = this.getControlsWidth() + 'px';
        }
    }

    layout(dimension: DOM.Dimension) {
        if (dimension.width < 400) {
            this.countElement?.classList.add('hide');

            this.inputBox.inputElement.style.paddingRight = '0px';
        } else {
            this.countElement?.classList.remove('hide');

            this.inputBox.inputElement.style.paddingRight = this.getControlsWidth() + 'px';
        }
    }

    private getControlsWidth(): number {
        const countWidth = this.countElement ? DOM.getTotalWidth(this.countElement) : 0;
        return countWidth + 20;
    }

    focus() {
        this.inputBox.focus();
        if (this.getValue()) {
            this.inputBox.select();
        }
    }

    hasFocus(): boolean {
        return this.inputBox.hasFocus();
    }

    clear() {
        this.inputBox.value = '';
    }

    getValue(): string {
        return this.inputBox.value;
    }

    setValue(value: string): string {
        return (this.inputBox.value = value);
    }

    override dispose(): void {
        this.options.focusKey?.set(false);
        super.dispose();
    }
}

export class EditPreferenceWidget<T> extends Disposable {
    private _line: number = -1;
    private _preferences: T[] = [];

    private readonly _editPreferenceDecoration: IEditorDecorationsCollection;

    private readonly _onClick = this._register(new Emitter<IEditorMouseEvent>());
    readonly onClick: Event<IEditorMouseEvent> = this._onClick.event;

    constructor(private editor: ICodeEditor) {
        super();
        this._editPreferenceDecoration = this.editor.createDecorationsCollection();
        this._register(
            this.editor.onMouseDown((e: IEditorMouseEvent) => {
                if (
                    e.target.type !== MouseTargetType.GUTTER_GLYPH_MARGIN ||
                    e.target.detail.isAfterLines ||
                    !this.isVisible()
                ) {
                    return;
                }
                this._onClick.fire(e);
            })
        );
    }

    get preferences(): T[] {
        return this._preferences;
    }

    getLine(): number {
        return this._line;
    }

    show(line: number, hoverMessage: string, preferences: T[]): void {
        this._preferences = preferences;
        const newDecoration: IModelDeltaDecoration[] = [];
        this._line = line;
        newDecoration.push({
            options: {
                description: 'edit-preference-widget-decoration',
                glyphMarginClassName: ThemeIcon.asClassName(settingsEditIcon),
                glyphMarginHoverMessage: new MarkdownString().appendText(hoverMessage),
                stickiness: TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges
            },
            range: { startLineNumber: line, startColumn: 1, endLineNumber: line, endColumn: 1 }
        });
        this._editPreferenceDecoration.set(newDecoration);
    }

    hide(): void {
        this._editPreferenceDecoration.clear();
    }

    isVisible(): boolean {
        return this._editPreferenceDecoration.length > 0;
    }

    override dispose(): void {
        this.hide();
        super.dispose();
    }
}
