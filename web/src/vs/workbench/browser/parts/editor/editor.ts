/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Dimension } from '@/vs/base/browser/dom.js';
import { ISerializableView } from '@/ui/base/grid/grid.js';
import { coalesce } from '@/vs/base/common/arrays.js';
import { Event } from '@/vs/base/common/event.js';
import { IDisposable } from '@/vs/base/common/lifecycle.js';
import { isObject } from '@/vs/base/common/types.js';
import * as z from '@/vs/base/common/zod.js';
import { IMenuActionOptions, MenuId } from '@/vs/platform/actions/common/actions.js';
import {
    IConfigurationChangeEvent,
    IConfigurationService
} from '@/vs/platform/configuration/common/configuration.js';
import {
    ContextKeyValue,
    IContextKey,
    IContextKeyService,
    RawContextKey
} from '@/vs/platform/contextkey/common/contextkey.js';
import { IEditorOptions } from '@/vs/platform/editor/common/editor.js';
import { IThemeService } from '@/vs/platform/theme/common/themeService.js';
import { IWindowsConfiguration } from '@/vs/platform/window/common/window.js';

import {
    EditorCloseContext,
    EditorInputWithOptions,
    GroupIdentifier,
    IEditorCloseEvent,
    IEditorIdentifier,
    IEditorPane,
    IEditorPartDecorationOptions,
    IEditorPartLimitOptions,
    IEditorPartOptions,
    IEditorPartOptionsChangeEvent,
    IEditorWillOpenEvent,
    IWorkbenchEditorConfiguration,
    SideBySideEditor
} from '@/vs/workbench/common/editor.js';
import { EditorInput } from '@/vs/workbench/common/editor/editorInput.js';
import { IAuxiliaryWindowOpenOptions } from '@/vs/workbench/services/auxiliaryWindow/browser/auxiliaryWindowService.js';
import {
    GroupActivationReason,
    GroupDirection,
    GroupsArrangement,
    GroupsOrder,
    IAuxiliaryEditorPart,
    ICloseEditorOptions,
    IEditorGroup,
    IEditorPart,
    IMergeGroupOptions,
    IModalEditorPart
} from '@/vs/workbench/services/editor/common/editorGroupsService.js';
import { IEditorService } from '@/vs/workbench/services/editor/common/editorService.js';
import type { IEditorTransferVeto } from '@/vs/workbench/browser/parts/editor/editorTransferVeto.js';

export interface IEditorPartCreationOptions {
    readonly restorePreviousState: boolean;
}

export const DEFAULT_EDITOR_MIN_DIMENSIONS = new Dimension(220, 70);
export const DEFAULT_EDITOR_MAX_DIMENSIONS = new Dimension(Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY);

export const CONNECTED_EDITOR_TABS_CLASS = 'modern-ui-connected-editor-tabs';
export const CONNECTED_EDITOR_TABS_SELECTOR = `.${CONNECTED_EDITOR_TABS_CLASS}`;

export const DEFAULT_EDITOR_PART_OPTIONS: IEditorPartOptions = {
    showTabs: 'multiple',
    highlightModifiedTabs: false,
    tabActionLocation: 'right',
    tabActionReserveSpace: true,
    tabActionCloseVisibility: true,
    tabActionUnpinVisibility: true,
    showTabIndex: false,
    alwaysShowEditorActions: false,
    tabSizing: 'fit',
    tabSizingFixedMinWidth: 50,
    tabSizingFixedMaxWidth: 160,
    pinnedTabSizing: 'normal',
    pinnedTabsOnSeparateRow: false,
    tabHeight: 'default',
    preventPinnedEditorClose: 'keyboardAndMouse',
    titleScrollbarSizing: 'default',
    titleScrollbarVisibility: 'auto',
    focusRecentEditorAfterClose: true,
    showIcons: true,
    hasIcons: true, // 'vs-seti' is our default icon theme
    enablePreview: true,
    openPositioning: 'right',
    openSideBySideDirection: 'right',
    closeEmptyGroups: true,
    labelFormat: 'default',
    splitSizing: 'auto',
    splitOnDragAndDrop: true,
    allowDropIntoGroup: true,
    dragToOpenWindow: true,
    centeredLayoutFixedWidth: false,
    doubleClickTabToToggleEditorGroupSizes: 'expand',
    editorActionsLocation: 'default',
    wrapTabs: false,
    enablePreviewFromQuickOpen: false,
    scrollToSwitchTabs: false,
    enablePreviewFromCodeNavigation: false,
    closeOnFileDelete: false,
    swipeToNavigate: false,
    mouseBackForwardToNavigate: true,
    restoreViewState: true,
    splitInGroupLayout: 'horizontal',
    revealIfOpen: false,
    // Properties that are Objects have to be defined as getters
    // to ensure no consumer modifies the default values
    get limit(): IEditorPartLimitOptions {
        return { enabled: false, value: 10, perEditorGroup: false, excludeDirty: false };
    },
    get decorations(): IEditorPartDecorationOptions {
        return { badges: true, colors: true };
    },
    get autoLockGroups(): Set<string> {
        return new Set<string>();
    }
};

const defaults = DEFAULT_EDITOR_PART_OPTIONS;
const editorPartOptions = z.object({
    wrapTabs: z.catch(z.boolean(), defaults.wrapTabs),
    scrollToSwitchTabs: z.catch(z.boolean(), defaults.scrollToSwitchTabs),
    highlightModifiedTabs: z.catch(z.boolean(), defaults.highlightModifiedTabs),
    tabActionReserveSpace: z.catch(z.boolean(), defaults.tabActionReserveSpace),
    tabActionCloseVisibility: z.catch(z.boolean(), defaults.tabActionCloseVisibility),
    tabActionUnpinVisibility: z.catch(z.boolean(), defaults.tabActionUnpinVisibility),
    showTabIndex: z.catch(z.boolean(), defaults.showTabIndex),
    alwaysShowEditorActions: z.catch(z.boolean(), defaults.alwaysShowEditorActions),
    pinnedTabsOnSeparateRow: z.catch(z.boolean(), defaults.pinnedTabsOnSeparateRow),
    focusRecentEditorAfterClose: z.catch(z.boolean(), defaults.focusRecentEditorAfterClose),
    showIcons: z.catch(z.boolean(), defaults.showIcons),
    enablePreview: z.catch(z.boolean(), defaults.enablePreview),
    enablePreviewFromQuickOpen: z.catch(z.boolean(), defaults.enablePreviewFromQuickOpen),
    enablePreviewFromCodeNavigation: z.catch(z.boolean(), defaults.enablePreviewFromCodeNavigation),
    closeOnFileDelete: z.catch(z.boolean(), defaults.closeOnFileDelete),
    closeEmptyGroups: z.catch(z.boolean(), defaults.closeEmptyGroups),
    revealIfOpen: z.catch(z.boolean(), defaults.revealIfOpen),
    swipeToNavigate: z.catch(z.boolean(), defaults.swipeToNavigate),
    mouseBackForwardToNavigate: z.catch(z.boolean(), defaults.mouseBackForwardToNavigate),
    restoreViewState: z.catch(z.boolean(), defaults.restoreViewState),
    splitOnDragAndDrop: z.catch(z.boolean(), defaults.splitOnDragAndDrop),
    allowDropIntoGroup: z.catch(z.boolean(), defaults.allowDropIntoGroup),
    dragToOpenWindow: z.catch(z.boolean(), defaults.dragToOpenWindow),
    centeredLayoutFixedWidth: z.catch(z.boolean(), defaults.centeredLayoutFixedWidth),
    hasIcons: z.catch(z.boolean(), defaults.hasIcons),
    tabSizingFixedMinWidth: z.catch(z.number(), defaults.tabSizingFixedMinWidth),
    tabSizingFixedMaxWidth: z.catch(z.number(), defaults.tabSizingFixedMaxWidth),
    showTabs: z.catch(z.enum(['multiple', 'single', 'none']), defaults.showTabs),
    tabActionLocation: z.catch(z.enum(['left', 'right']), defaults.tabActionLocation),
    tabSizing: z.catch(z.enum(['fit', 'shrink', 'fixed']), defaults.tabSizing),
    pinnedTabSizing: z.catch(z.enum(['normal', 'compact', 'shrink']), defaults.pinnedTabSizing),
    tabHeight: z.catch(z.enum(['default', 'compact']), defaults.tabHeight),
    preventPinnedEditorClose: z.catch(
        z.enum(['keyboardAndMouse', 'keyboard', 'mouse', 'never']),
        defaults.preventPinnedEditorClose
    ),
    titleScrollbarSizing: z.catch(z.enum(['default', 'large']), defaults.titleScrollbarSizing),
    titleScrollbarVisibility: z.catch(z.enum(['auto', 'visible', 'hidden']), defaults.titleScrollbarVisibility),
    openPositioning: z.catch(z.enum(['left', 'right', 'first', 'last']), defaults.openPositioning),
    openSideBySideDirection: z.catch(z.enum(['right', 'down']), defaults.openSideBySideDirection),
    labelFormat: z.catch(z.enum(['default', 'short', 'medium', 'long']), defaults.labelFormat),
    splitInGroupLayout: z.catch(z.enum(['vertical', 'horizontal']), defaults.splitInGroupLayout),
    splitSizing: z.catch(z.enum(['distribute', 'split', 'auto']), defaults.splitSizing),
    doubleClickTabToToggleEditorGroupSizes: z.catch(
        z.enum(['maximize', 'expand', 'off']),
        defaults.doubleClickTabToToggleEditorGroupSizes
    ),
    editorActionsLocation: z.catch(z.enum(['default', 'titleBar', 'hidden']), defaults.editorActionsLocation),
    autoLockGroups: z.custom<Set<string>>((value) => value instanceof Set),
    limit: z.catch(
        z.object({
            enabled: z.catch(z.boolean(), defaults.limit.enabled),
            value: z.catch(z.number(), defaults.limit.value),
            perEditorGroup: z.catch(z.boolean(), defaults.limit.perEditorGroup),
            excludeDirty: z.catch(z.boolean(), defaults.limit.excludeDirty)
        }),
        () => defaults.limit
    ),
    decorations: z.catch(
        z.object({
            badges: z.catch(z.boolean(), defaults.decorations.badges),
            colors: z.catch(z.boolean(), defaults.decorations.colors)
        }),
        () => defaults.decorations
    )
});

export function impactsEditorPartOptions(event: IConfigurationChangeEvent): boolean {
    return (
        event.affectsConfiguration('workbench.editor') ||
        event.affectsConfiguration('workbench.iconTheme') ||
        event.affectsConfiguration('window.density')
    );
}

export function getEditorPartOptions(
    configurationService: IConfigurationService,
    themeService: IThemeService
): IEditorPartOptions {
    const options = { ...DEFAULT_EDITOR_PART_OPTIONS, hasIcons: themeService.getFileIconTheme().hasFileIcons };

    const config = configurationService.getValue<IWorkbenchEditorConfiguration>();
    if (config?.workbench?.editor) {
        // Assign all primitive configuration over
        Object.assign(options, config.workbench.editor);

        // Special handle array types and convert to Set
        if (isObject(config.workbench.editor.autoLockGroups)) {
            options.autoLockGroups = DEFAULT_EDITOR_PART_OPTIONS.autoLockGroups;

            for (const [editorId, enablement] of Object.entries(config.workbench.editor.autoLockGroups)) {
                if (enablement === true) {
                    options.autoLockGroups.add(editorId);
                }
            }
        } else {
            options.autoLockGroups = DEFAULT_EDITOR_PART_OPTIONS.autoLockGroups;
        }
    }

    const windowConfig = configurationService.getValue<IWindowsConfiguration>();
    if (windowConfig?.window?.density?.editorTabHeight) {
        options.tabHeight = windowConfig.window.density.editorTabHeight;
    }

    // Migrate: Show tabs (config migration kicks in very late and can cause flicker otherwise)
    if (typeof options.showTabs === 'boolean') {
        options.showTabs = options.showTabs ? 'multiple' : 'single';
    }

    return editorPartOptions.parse(options);
}

/**
 * A helper to access editor groups across all opened editor parts.
 */
export interface IEditorPartsView {
    readonly mainPart: IEditorGroupsView;
    registerPart(part: IEditorPart): IDisposable;

    /**
     * The main part of a window: the first part created in it, or the
     * main part if the window has none.
     */
    getWindowMainPart(windowId: number): IEditorGroupsView;

    readonly activeGroup: IEditorGroupView;
    readonly groups: IEditorGroupView[];
    getGroup(identifier: GroupIdentifier): IEditorGroupView | undefined;
    getGroups(order?: GroupsOrder): IEditorGroupView[];

    readonly count: number;

    createAuxiliaryEditorPart(options?: IAuxiliaryWindowOpenOptions): Promise<IAuxiliaryEditorPart>;
    createModalEditorPart(): Promise<IModalEditorPart>;

    bind<T extends ContextKeyValue>(contextKey: RawContextKey<T>, group: IEditorGroupView): IContextKey<T>;

    /** Tells the user why editors cannot move or copy to another group, such as with the group they are in. */
    showTransferVeto(veto: IEditorTransferVeto): void;
}

/**
 * A helper to access and mutate editor groups within an editor part.
 */
/** How editors are transferred to a group, which decides where they land (see `IEditorGroupsView.getTransferTarget`). */
export const enum GroupTransferKind {
    /** Into the group itself, such as merging a group or dropping editors into it. */
    Merge,
    /** As `moveGroup` moves a group beside it: in its grid within a part, else the target part adds it. */
    MoveGroup,
    /** As `copyGroup` copies a group beside it: the part of the group adds the copy. */
    CopyGroup,
    /** Into a group that the part of the group adds beside it, such as a split for dropped editors. */
    AddGroup
}

export interface IEditorGroupsView {
    readonly windowId: number;

    readonly groups: IEditorGroupView[];
    readonly activeGroup: IEditorGroupView;

    readonly partOptions: IEditorPartOptions;
    readonly onDidChangeEditorPartOptions: Event<IEditorPartOptionsChangeEvent>;

    /** Whether the part was created asking for it (see `ICreateEditorPartOptions.singleTabTitleProvidedByEditor`). */
    readonly singleTabTitleProvidedByEditor?: boolean;

    readonly onDidVisibilityChange: Event<boolean>;

    getGroup(identifier: GroupIdentifier): IEditorGroupView | undefined;
    getGroups(order: GroupsOrder): IEditorGroupView[];

    activateGroup(
        identifier: IEditorGroupView | GroupIdentifier,
        preserveWindowOrder?: boolean,
        reason?: GroupActivationReason
    ): IEditorGroupView;
    restoreGroup(identifier: IEditorGroupView | GroupIdentifier): IEditorGroupView;

    addGroup(
        location: IEditorGroupView | GroupIdentifier,
        direction: GroupDirection,
        groupToCopy?: IEditorGroupView
    ): IEditorGroupView;

    /**
     * The group beside which {@link addGroup} adds a group asked for beside `location`: `location`, unless this view
     * adds its groups elsewhere, such as a compact auxiliary window, which adds them to the main window.
     */
    getAddGroupLocation(location: IEditorGroupView): IEditorGroupView;

    /**
     * The group where a transfer of the editors of `source` to `location` puts them, as the operation of `kind` runs:
     * `location` itself, or the group beside which the part that adds the group adds it (see {@link getAddGroupLocation}).
     */
    getTransferTarget(
        kind: GroupTransferKind,
        source: IEditorGroupView | GroupIdentifier,
        location: IEditorGroupView
    ): IEditorGroupView;
    mergeGroup(
        group: IEditorGroupView | GroupIdentifier,
        target: IEditorGroupView | GroupIdentifier,
        options?: IMergeGroupOptions
    ): boolean;

    moveGroup(
        group: IEditorGroupView | GroupIdentifier,
        location: IEditorGroupView | GroupIdentifier,
        direction: GroupDirection
    ): IEditorGroupView;
    copyGroup(
        group: IEditorGroupView | GroupIdentifier,
        location: IEditorGroupView | GroupIdentifier,
        direction: GroupDirection
    ): IEditorGroupView;

    removeGroup(group: IEditorGroupView | GroupIdentifier, preserveFocus?: boolean): void;

    arrangeGroups(arrangement: GroupsArrangement, target?: IEditorGroupView | GroupIdentifier): void;
    toggleMaximizeGroup(group?: IEditorGroupView | GroupIdentifier): void;
    toggleExpandGroup(group?: IEditorGroupView | GroupIdentifier): void;
}

export interface IEditorGroupTitleHeight {
    /**
     * The overall height of the editor group title control.
     */
    readonly total: number;

    /**
     * The height offset to e.g. use when drawing drop overlays.
     * This number may be smaller than `height` if the title control
     * decides to have an `offset` that is within the title control
     * (e.g. when breadcrumbs are enabled).
     */
    readonly offset: number;
}

export interface IEditorGroupViewOptions {
    /**
     * Whether the editor group should receive keyboard focus
     * after creation or not.
     */
    readonly preserveFocus?: boolean;

    /**
     * Optional menu ids used by the group header and tab bar. When unset the
     * workbench uses the shared defaults and renders no custom header actions.
     */
    readonly menuIds?: IEditorGroupMenuIds;

    /** Shows the full-width group header with its configured actions and breadcrumbs. */
    readonly showHeader?: boolean;

    /** Reserves the enabled group header for an editor even when its breadcrumbs and actions are empty. */
    readonly reserveHeaderSpace?: (editor: EditorInput | undefined) => boolean;

    /**
     * Whether the enabled group header of the active editor is laid out across the full group
     * width, including the content left and right insets. By default the header follows the
     * inset editor content.
     */
    readonly headerSpansContentInset?: (editor: EditorInput | undefined) => boolean;

    /**
     * Whether the enabled group header shows for the active editor, such as not for a terminal in a group that shows its
     * header only for other editors. When unset, it shows for every editor.
     */
    readonly showHeaderFor?: (editor: EditorInput | undefined) => boolean;

    /** Uses the modern UI presentation for editor tabs. */
    readonly useModernUITabs?: boolean;

    /**
     * Hides the actions that lock and unlock the group, such as for a group its owner keeps locked so that other editors
     * do not open in it.
     */
    readonly hideLockActions?: boolean;
}

export interface IEditorGroupMenuIds {
    /** Menu whose actions render as the leading (left) header toolbar. */
    readonly headerPrimary?: MenuId;
    /** Menu whose actions render as the trailing (right) header toolbar. */
    readonly headerSecondary?: MenuId;
    /** Menu whose actions render after the trailing header toolbar. */
    readonly headerLayout?: MenuId;
    /** Menu whose actions render in the editor-actions toolbar on the tab bar. */
    readonly editorActions?: MenuId;
    /** Menu shown when right-clicking the empty tab-bar area. */
    readonly tabsBarContext?: MenuId;
    /** Menu whose actions populate the add-tab (`+`) control in the tab bar. */
    readonly tabsBarAddTab?: MenuId;
    /**
     * Whether the add-tab menu lists the entry picked last first, as its default entry that a second press of the
     * add-tab control picks.
     */
    readonly tabsBarAddTabRecentFirst?: boolean;
}

/**
 * The menu of an editor's own actions, with the context its actions show and run in, which the tab bar of its group
 * shows in place of the group's editor actions, such as the actions of the title the editor renders itself.
 */
export interface IEditorPaneTitleMenu {
    readonly menuId: MenuId;
    /** The context the actions of the menu show in, such as the editor's own scope. */
    readonly contextKeyService: IContextKeyService;
    /** The options of the actions of the menu, such as the arguments their commands run with. */
    readonly options: IMenuActionOptions;
}

/**
 * A helper to access and mutate an editor group within an editor part.
 */
export interface IEditorGroupView extends IDisposable, ISerializableView, IEditorGroup {
    readonly onDidFocus: Event<void>;

    readonly onWillOpenEditor: Event<IEditorWillOpenEvent>;
    readonly onDidOpenEditorFail: Event<EditorInput>;

    readonly onDidCloseEditor: Event<IEditorCloseEvent>;

    /**
     * Fires when the group lays itself out again at its last size, such as
     * when the height of its title changes.
     */
    readonly onDidRelayout: Event<void>;

    readonly groupsView: IEditorGroupsView;

    /**
     * A promise that resolves when the group has been restored.
     *
     * For a group with active editor, the promise will resolve
     * when the active editor has finished to resolve.
     */
    readonly whenRestored: Promise<void>;

    readonly titleHeight: IEditorGroupTitleHeight;

    readonly disposed: boolean;

    /** Whether the active editor is still being opened. */
    readonly isOpeningEditor: boolean;

    setActive(isActive: boolean): void;

    notifyIndexChanged(newIndex: number): void;
    notifyLabelChanged(newLabel: string): void;

    openEditor(
        editor: EditorInput,
        options?: IEditorOptions,
        internalOptions?: IInternalEditorOpenOptions
    ): Promise<IEditorPane | undefined>;

    closeEditor(
        editor?: EditorInput,
        options?: ICloseEditorOptions,
        internalOptions?: IInternalEditorCloseOptions
    ): Promise<boolean>;

    relayout(): void;
}

export function fillActiveEditorSelection(
    group: IEditorGroup,
    expectedActiveEditor: EditorInput,
    options: IEditorOptions
): IEditorOptions {
    if (group.activeEditor && expectedActiveEditor.matches(group.activeEditor)) {
        return group.activeEditorPane?.getSelection?.()?.restore(options) ?? options;
    }

    return options;
}

export function fillActiveEditorViewState(
    group: IEditorGroup,
    expectedActiveEditor?: EditorInput,
    presetOptions?: IEditorOptions
): IEditorOptions {
    if (!expectedActiveEditor || !group.activeEditor || expectedActiveEditor.matches(group.activeEditor)) {
        const options: IEditorOptions = { ...presetOptions, viewState: group.activeEditorPane?.getViewState() };

        return options;
    }

    return presetOptions || {};
}

export function prepareMoveCopyEditors(
    sourceGroup: IEditorGroup,
    editors: EditorInput[],
    preserveFocus?: boolean
): EditorInputWithOptions[] {
    if (editors.length === 0) {
        return [];
    }

    const editorsWithOptions: EditorInputWithOptions[] = [];

    let activeEditor: EditorInput | undefined;
    const inactiveEditors: EditorInput[] = [];
    for (const editor of editors) {
        if (!activeEditor && sourceGroup.isActive(editor)) {
            activeEditor = editor;
        } else {
            inactiveEditors.push(editor);
        }
    }

    if (!activeEditor) {
        activeEditor = inactiveEditors.shift(); // just take the first editor as active if none is active
    }

    // ensure inactive editors are then sorted by inverse visual order
    // so that we can preserve the order in the target group. we inverse
    // because editors will open to the side of the active editor as
    // inactive editors, and the active editor is always the reference
    inactiveEditors.sort((a, b) => sourceGroup.getIndexOfEditor(b) - sourceGroup.getIndexOfEditor(a));

    const sortedEditors = coalesce([activeEditor, ...inactiveEditors]);
    for (let i = 0; i < sortedEditors.length; i++) {
        const editor = sortedEditors[i];
        editorsWithOptions.push({
            editor,
            options: { pinned: true, sticky: sourceGroup.isSticky(editor), inactive: i > 0, preserveFocus }
        });
    }

    return editorsWithOptions;
}

/**
 * A sub-interface of IEditorService to hide some workbench-core specific
 * events from clients.
 */
export interface EditorServiceImpl extends IEditorService {
    /**
     * Emitted when an editor failed to open.
     */
    readonly onDidOpenEditorFail: Event<IEditorIdentifier>;

    /**
     * Emitted when the list of most recently active editors change.
     */
    readonly onDidMostRecentlyActiveEditorsChange: Event<void>;
}

export interface IInternalEditorTitleControlOptions {
    /**
     * A hint to defer updating the title control for perf reasons.
     * The caller must ensure to update the title control then.
     */
    readonly skipTitleUpdate?: boolean;
}

export interface IInternalEditorOpenOptions extends IInternalEditorTitleControlOptions {
    /**
     * Whether to consider a side by side editor as matching
     * when figuring out if the editor to open is already
     * opened or not. By default, side by side editors will
     * not be considered as matching, even if the editor is
     * opened in one of the sides.
     */
    readonly supportSideBySide?: SideBySideEditor.ANY | SideBySideEditor.BOTH;

    /**
     * When set to `true`, pass DOM focus into the tab control.
     */
    readonly focusTabControl?: boolean;

    /**
     * When set to `true`, will not attempt to move the window to
     * the top that the editor opens in.
     */
    readonly preserveWindowOrder?: boolean;

    /**
     * Inactive editors to select after opening the active selected editor.
     */
    readonly inactiveSelection?: EditorInput[];
}

export interface IInternalEditorCloseOptions extends IInternalEditorTitleControlOptions {
    /**
     * A hint that the editor is closed due to an error opening. This can be
     * used to optimize how error toasts are appearing if any.
     */
    readonly fromError?: boolean;

    /**
     * Additional context as to why an editor is closed.
     */
    readonly context?: EditorCloseContext;

    /**
     * Forces the editor to close even if it declares
     * `EditorInputCapabilities.CannotClose`.
     */
    readonly force?: boolean;

    /**
     * Closes the editor without asking to save it, for an editor that does
     * not hold the changes it reports, such as one that failed to resolve.
     */
    readonly skipConfirmation?: boolean;
}

export interface IInternalMoveCopyOptions extends IInternalEditorOpenOptions {
    /**
     * Whether to close the editor at the source or keep it.
     */
    readonly keepCopy?: boolean;
}
