/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import '@/vs/workbench/contrib/comments/browser/media/panel.css';
import * as dom from '@vswork/core/browser/dom.js';
import type { ITreeElement } from '@vswork/ui/base/tree/tree.js';
import { basename } from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import * as nls from '@vswork/core/nls.js';
import { isCodeEditor } from '@vswork/editor/browser/editorBrowser.js';
import { IRange } from '@vswork/editor/common/core/range.js';
import { CommentThreadApplicability } from '@vswork/editor/common/languages.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IContextKey, IContextKeyService, RawContextKey } from '@vswork/platform/contextkey/common/contextkey.js';
import { IContextMenuService } from '@vswork/platform/contextview/browser/contextView.js';
import { IHoverService } from '@vswork/platform/hover/browser/hover.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import { IStorageService, StorageScope, StorageTarget } from '@vswork/platform/storage/common/storage.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';
import { IUriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentity.js';

import { registerNavigableContainer } from '@/vs/workbench/browser/actions/widgetNavigationCommands.js';
import { ResourceLabels } from '@/vs/workbench/browser/labels.js';
import { FilterViewPane, IViewPaneOptions } from '@/vs/workbench/browser/parts/views/viewPane.js';
import { Memento } from '@/vs/workbench/common/memento.js';
import { IViewDescriptorService } from '@/vs/workbench/common/views.js';
import { IEditorService } from '@/vs/workbench/services/editor/common/editorService.js';
import { IPathService } from '@/vs/workbench/services/path/common/pathService.js';
import { AccessibilityVerbositySettingId } from '@/vs/workbench/contrib/accessibility/browser/accessibilityConfiguration.js';
import { AccessibleViewAction } from '@/vs/workbench/contrib/accessibility/browser/accessibleViewActions.js';
import { CommentNode, ICommentThreadChangedEvent, ResourceWithCommentThreads } from '@/vs/workbench/contrib/comments/common/commentModel.js';
import { CommentsViewFilterFocusContextKey, ICommentsView } from '@/vs/workbench/contrib/comments/browser/comments.js';
import { revealCommentThread } from '@/vs/workbench/contrib/comments/browser/commentsController.js';
import { ICommentService, IWorkspaceCommentThreadsEvent } from '@/vs/workbench/contrib/comments/browser/commentService.js';
import { FilterOptions } from '@/vs/workbench/contrib/comments/browser/commentsFilterOptions.js';
import { CommentsModel, type ICommentsModel, threadHasMeaningfulComments } from '@/vs/workbench/contrib/comments/browser/commentsModel.js';
import { COMMENTS_VIEW_TITLE, CommentsList, type CommentsTreeNode, Filter } from '@/vs/workbench/contrib/comments/browser/commentsTreeViewer.js';
import { CommentsFilters, CommentsFiltersChangeEvent, CommentsSortOrder } from '@/vs/workbench/contrib/comments/browser/commentsViewActions.js';

export const CONTEXT_KEY_HAS_COMMENTS = new RawContextKey<boolean>('commentsView.hasComments', false);
export const CONTEXT_KEY_SOME_COMMENTS_EXPANDED = new RawContextKey<boolean>(
    'commentsView.someCommentsExpanded',
    false
);
export const CONTEXT_KEY_COMMENT_FOCUSED = new RawContextKey<boolean>('commentsView.commentFocused', false);
const VIEW_STORAGE_ID = 'commentsViewState';

interface CommentsViewState {
    filter?: string;
    filterHistory?: string[];
    showResolved?: boolean;
    showUnresolved?: boolean;
    sortBy?: CommentsSortOrder;
}

function createResourceCommentsIterator(model: ICommentsModel): Iterable<ITreeElement<CommentsTreeNode>> {
    const result: ITreeElement<CommentsTreeNode>[] = [];

    for (const m of model.resourceCommentThreads) {
        const children = [];
        for (const r of m.commentThreads) {
            if (threadHasMeaningfulComments(r.thread)) {
                children.push({ element: r });
            }
        }
        if (children.length > 0) {
            result.push({ element: m, children });
        }
    }
    return result;
}

export class CommentsPanel extends FilterViewPane implements ICommentsView {
    private treeLabels!: ResourceLabels;
    private tree: CommentsList | undefined;
    private treeContainer!: HTMLElement;
    private messageBoxContainer!: HTMLElement;
    private totalComments: number = 0;
    private readonly hasCommentsContextKey: IContextKey<boolean>;
    private readonly someCommentsExpandedContextKey: IContextKey<boolean>;
    private readonly commentsFocusedContextKey: IContextKey<boolean>;
    private readonly filter: Filter;
    readonly filters: CommentsFilters;

    private currentHeight = 0;
    private currentWidth = 0;
    private readonly viewState: CommentsViewState;
    private readonly stateMemento: Memento<CommentsViewState>;
    private cachedFilterStats: { total: number; filtered: number } | undefined = undefined;

    readonly onDidChangeVisibility = this.onDidChangeBodyVisibility;

    get focusedCommentNode(): CommentNode | undefined {
        const focused = this.tree?.getFocus();
        if (focused?.length === 1 && focused[0] instanceof CommentNode) {
            return focused[0];
        }
        return undefined;
    }

    get focusedCommentInfo(): string | undefined {
        if (!this.focusedCommentNode) {
            return;
        }
        return this.getScreenReaderInfoForNode(this.focusedCommentNode);
    }

    focusNextNode(): void {
        if (!this.tree) {
            return;
        }
        const focused = this.tree.getFocus()?.[0];
        if (!focused) {
            return;
        }
        let next = this.tree.navigate(focused).next();
        while (next && !(next instanceof CommentNode)) {
            next = this.tree.navigate(next).next();
        }
        if (!next) {
            return;
        }
        this.tree.setFocus([next]);
    }

    focusPreviousNode(): void {
        if (!this.tree) {
            return;
        }
        const focused = this.tree.getFocus()?.[0];
        if (!focused) {
            return;
        }
        let previous = this.tree.navigate(focused).previous();
        while (previous && !(previous instanceof CommentNode)) {
            previous = this.tree.navigate(previous).previous();
        }
        if (!previous) {
            return;
        }
        this.tree.setFocus([previous]);
    }

    constructor(
        options: IViewPaneOptions,
        @IInstantiationService instantiationService: IInstantiationService,
        @IViewDescriptorService viewDescriptorService: IViewDescriptorService,
        @IEditorService private readonly editorService: IEditorService,
        @IConfigurationService configurationService: IConfigurationService,
        @IContextKeyService contextKeyService: IContextKeyService,
        @IContextMenuService contextMenuService: IContextMenuService,
        @IKeybindingService keybindingService: IKeybindingService,
        @IOpenerService openerService: IOpenerService,
        @IThemeService themeService: IThemeService,
        @ICommentService private readonly commentService: ICommentService,
        @IHoverService hoverService: IHoverService,
        @IUriIdentityService
        private readonly uriIdentityService: IUriIdentityService,
        @IStorageService storageService: IStorageService,
        @IPathService private readonly pathService: IPathService
    ) {
        const stateMemento = new Memento<CommentsViewState>(VIEW_STORAGE_ID, storageService);
        const viewState = stateMemento.getMemento(StorageScope.WORKSPACE, StorageTarget.MACHINE);
        super(
            {
                ...options,
                filterOptions: {
                    placeholder: nls.localize('comments.filter.placeholder', 'Filter (e.g. text, author)'),
                    ariaLabel: nls.localize('comments.filter.ariaLabel', 'Filter comments'),
                    history: viewState.filterHistory || [],
                    text: viewState.filter || '',
                    focusContextKey: CommentsViewFilterFocusContextKey.key
                }
            },
            keybindingService,
            contextMenuService,
            configurationService,
            contextKeyService,
            viewDescriptorService,
            instantiationService,
            openerService,
            themeService,
            hoverService
        );
        this.hasCommentsContextKey = CONTEXT_KEY_HAS_COMMENTS.bindTo(contextKeyService);
        this.someCommentsExpandedContextKey = CONTEXT_KEY_SOME_COMMENTS_EXPANDED.bindTo(contextKeyService);
        this.commentsFocusedContextKey = CONTEXT_KEY_COMMENT_FOCUSED.bindTo(contextKeyService);
        this.stateMemento = stateMemento;
        this.viewState = viewState;

        this.filters = this._register(
            new CommentsFilters(
                {
                    showResolved: this.viewState.showResolved !== false,
                    showUnresolved: this.viewState.showUnresolved !== false,
                    sortBy: this.viewState.sortBy ?? CommentsSortOrder.ResourceAscending
                },
                this.contextKeyService
            )
        );
        this.filter = new Filter(
            new FilterOptions(this.filterWidget.getFilterText(), this.filters.showResolved, this.filters.showUnresolved)
        );

        this._register(
            this.filters.onDidChange((event: CommentsFiltersChangeEvent) => {
                if (event.showResolved || event.showUnresolved) {
                    this.updateFilter();
                }
                if (event.sortBy) {
                    this.refresh()?.catch(onUnexpectedError);
                }
            })
        );
        this._register(this.filterWidget.onDidChangeFilterText(() => this.updateFilter()));
    }

    override saveState(): void {
        this.viewState.filter = this.filterWidget.getFilterText();
        this.viewState.filterHistory = this.filterWidget.getHistory();
        this.viewState.showResolved = this.filters.showResolved;
        this.viewState.showUnresolved = this.filters.showUnresolved;
        this.viewState.sortBy = this.filters.sortBy;
        this.stateMemento.saveMemento();
        super.saveState();
    }

    override render(): void {
        super.render();
        this._register(
            registerNavigableContainer({
                name: 'commentsView',
                focusNotifiers: [this, this.filterWidget],
                focusNextWidget: () => {
                    if (this.filterWidget.hasFocus()) {
                        this.focus();
                    }
                },
                focusPreviousWidget: () => {
                    if (!this.filterWidget.hasFocus()) {
                        this.focusFilter();
                    }
                }
            })
        );
    }

    public focusFilter(): void {
        this.filterWidget.focus();
    }

    public clearFilterText(): void {
        this.filterWidget.setFilterText('');
    }

    public getFilterStats(): { total: number; filtered: number } {
        if (!this.cachedFilterStats) {
            this.cachedFilterStats = { total: this.totalComments, filtered: this.tree?.getVisibleItemCount() ?? 0 };
        }

        return this.cachedFilterStats;
    }

    private updateFilter() {
        this.filter.options = new FilterOptions(
            this.filterWidget.getFilterText(),
            this.filters.showResolved,
            this.filters.showUnresolved
        );
        this.tree?.filterComments();

        this.cachedFilterStats = undefined;
        const { total, filtered } = this.getFilterStats();
        this.filterWidget.updateBadge(
            total === filtered || total === 0
                ? undefined
                : nls.localize('showing filtered results', 'Showing {0} of {1}', filtered, total)
        );
        this.filterWidget.checkMoreFilters(!this.filters.showResolved || !this.filters.showUnresolved);
    }

    protected override renderBody(container: HTMLElement): void {
        super.renderBody(container);

        container.classList.add('comments-panel');

        const domContainer = dom.append(container, dom.$('.comments-panel-container'));

        this.treeContainer = dom.append(domContainer, dom.$('.tree-container'));
        this.treeContainer.classList.add('file-icon-themable-tree', 'show-file-icons');

        this.cachedFilterStats = undefined;
        this.createTree();
        this.createMessageBox(domContainer);

        this._register(this.commentService.onDidSetAllCommentThreads(this.onAllCommentsChanged.bind(this)));
        this._register(this.commentService.onDidUpdateCommentThreads(this.onCommentsUpdated.bind(this)));
        this._register(this.commentService.onDidDeleteDataProvider(this.onDataProviderDeleted.bind(this)));

        this._register(
            this.onDidChangeBodyVisibility((visible) => {
                if (visible) {
                    this.refresh()?.catch(onUnexpectedError);
                }
            })
        );

        this.renderComments();
    }

    public override focus(): void {
        super.focus();

        const element = this.tree?.getHTMLElement();
        if (element && dom.isActiveElement(element)) {
            return;
        }

        if (!this.commentService.commentsModel.hasCommentThreads() && this.messageBoxContainer) {
            this.messageBoxContainer.focus();
        } else if (this.tree) {
            this.tree.domFocus();
        }
    }

    private renderComments(): void {
        this.treeContainer.classList.toggle('hidden', !this.commentService.commentsModel.hasCommentThreads());
        this.renderMessage();
        this.tree?.setChildren(null, createResourceCommentsIterator(this.commentService.commentsModel));
    }

    public collapseAll() {
        if (this.tree) {
            this.tree.collapseAll();
            this.tree.setSelection([]);
            this.tree.setFocus([]);
            this.tree.domFocus();
            this.tree.focusFirst();
        }
    }

    public expandAll() {
        if (this.tree) {
            this.tree.expandAll();
            this.tree.setSelection([]);
            this.tree.setFocus([]);
            this.tree.domFocus();
            this.tree.focusFirst();
        }
    }

    public get hasRendered(): boolean {
        return !!this.tree;
    }

    protected layoutBodyContent(height: number = this.currentHeight, width: number = this.currentWidth): void {
        if (this.messageBoxContainer) {
            this.messageBoxContainer.style.height = `${height}px`;
        }
        this.tree?.layout(height, width);
        this.currentHeight = height;
        this.currentWidth = width;
    }

    private createMessageBox(parent: HTMLElement): void {
        this.messageBoxContainer = dom.append(parent, dom.$('.message-box-container'));
        this.messageBoxContainer.setAttribute('tabIndex', '0');
    }

    private renderMessage(): void {
        this.messageBoxContainer.textContent = this.commentService.commentsModel.getMessage();
        this.messageBoxContainer.classList.toggle('hidden', this.commentService.commentsModel.hasCommentThreads());
    }

    private makeCommentLocationLabel(file: URI, range?: IRange) {
        const fileLabel = basename(file);
        if (!range) {
            return nls.localize('fileCommentLabel', 'in {0}', fileLabel);
        }
        if (range.startLineNumber === range.endLineNumber) {
            return nls.localize(
                'oneLineCommentLabel',
                'at line {0} column {1} in {2}',
                range.startLineNumber,
                range.startColumn,
                fileLabel
            );
        } else {
            return nls.localize(
                'multiLineCommentLabel',
                'from line {0} to line {1} in {2}',
                range.startLineNumber,
                range.endLineNumber,
                fileLabel
            );
        }
    }

    private makeScreenReaderLabelInfo(element: CommentNode, forAriaLabel?: boolean) {
        const userName = element.comment.userName;
        const locationLabel = this.makeCommentLocationLabel(element.resource, element.range);
        const replyCountLabel = this.getReplyCountAsString(element, forAriaLabel);
        const bodyLabel = typeof element.comment.body === 'string' ? element.comment.body : element.comment.body.value;

        return { userName, locationLabel, replyCountLabel, bodyLabel };
    }

    private getScreenReaderInfoForNode(element: CommentNode, forAriaLabel?: boolean): string {
        let accessibleViewHint = '';
        if (forAriaLabel && this.configurationService.getValue(AccessibilityVerbositySettingId.Comments)) {
            const kbLabel = this.keybindingService.lookupKeybinding(AccessibleViewAction.id)?.getAriaLabel();
            accessibleViewHint = kbLabel
                ? nls.localize('accessibleViewHint', '\nInspect this in the accessible view ({0}).', kbLabel)
                : nls.localize(
                      'acessibleViewHintNoKbOpen',
                      '\nInspect this in the accessible view via the command Open Accessible View which is currently not triggerable via keybinding.'
                  );
        }
        const replies = this.getRepliesAsString(element, forAriaLabel);
        const editor = this.editorService.findEditors(element.resource);
        const codeEditor = this.editorService.activeEditorPane?.getControl();
        let relevantLines;
        if (element.range && editor?.length && isCodeEditor(codeEditor)) {
            relevantLines = codeEditor.getModel()?.getValueInRange(element.range);
            if (relevantLines) {
                relevantLines = '\nCorresponding code: \n' + relevantLines;
            }
        }
        if (!relevantLines) {
            relevantLines = '';
        }

        const labelInfo = this.makeScreenReaderLabelInfo(element, forAriaLabel);

        if (element.threadRelevance === CommentThreadApplicability.Outdated) {
            return (
                nls.localize(
                    'resourceWithCommentLabelOutdated',
                    'Outdated from {0}: {1}\n{2}\n{3}\n{4}',
                    labelInfo.userName,
                    labelInfo.bodyLabel,
                    labelInfo.locationLabel,
                    labelInfo.replyCountLabel,
                    relevantLines
                ) +
                replies +
                accessibleViewHint
            );
        } else {
            return (
                nls.localize(
                    'resourceWithCommentLabel',
                    '{0}: {1}\n{2}\n{3}\n{4}',
                    labelInfo.userName,
                    labelInfo.bodyLabel,
                    labelInfo.locationLabel,
                    labelInfo.replyCountLabel,
                    relevantLines
                ) +
                replies +
                accessibleViewHint
            );
        }
    }

    private getRepliesAsString(node: CommentNode, forAriaLabel?: boolean): string {
        if (!node.replies.length || forAriaLabel) {
            return '';
        }
        return (
            '\n' +
            node.replies
                .map((reply) =>
                    nls.localize(
                        'resourceWithRepliesLabel',
                        '{0} {1}',
                        reply.comment.userName,
                        typeof reply.comment.body === 'string' ? reply.comment.body : reply.comment.body.value
                    )
                )
                .join('\n')
        );
    }

    private getReplyCountAsString(node: CommentNode, forAriaLabel?: boolean): string {
        return node.replies.length && !forAriaLabel
            ? nls.localize('replyCount', ' {0} replies,', node.replies.length)
            : '';
    }

    private createTree(): void {
        this.treeLabels = this._register(this.instantiationService.createInstance(ResourceLabels, this));
        this.tree = this._register(
            this.instantiationService.createInstance(CommentsList, this.treeLabels, this.treeContainer, {
                overrideStyles: this.getLocationBasedColors().listOverrideStyles,
                selectionNavigation: true,
                filter: this.filter,
                sorter: {
                    compare: (a: CommentsTreeNode, b: CommentsTreeNode) => {
                        if (a instanceof CommentsModel || b instanceof CommentsModel) {
                            return 0;
                        }
                        if (this.filters.sortBy === CommentsSortOrder.UpdatedAtDescending) {
                            return a.lastUpdatedAt > b.lastUpdatedAt ? -1 : 1;
                        } else if (this.filters.sortBy === CommentsSortOrder.ResourceAscending) {
                            if (a instanceof ResourceWithCommentThreads && b instanceof ResourceWithCommentThreads) {
                                const workspaceScheme = this.pathService.defaultUriScheme;
                                if (
                                    a.resource.scheme !== b.resource.scheme &&
                                    (a.resource.scheme === workspaceScheme || b.resource.scheme === workspaceScheme)
                                ) {
                                    // Workspace scheme should always come first
                                    return b.resource.scheme === workspaceScheme ? 1 : -1;
                                }
                                return a.resource.toString() > b.resource.toString() ? 1 : -1;
                            } else if (
                                a instanceof CommentNode &&
                                b instanceof CommentNode &&
                                a.thread.range &&
                                b.thread.range
                            ) {
                                return a.thread.range?.startLineNumber > b.thread.range?.startLineNumber ? 1 : -1;
                            }
                        }
                        return 0;
                    }
                },
                keyboardNavigationLabelProvider: {
                    getKeyboardNavigationLabel: (_item: CommentsTreeNode) => {
                        return undefined;
                    }
                },
                accessibilityProvider: {
                    getAriaLabel: (element: CommentsTreeNode): string => {
                        if (element instanceof CommentsModel) {
                            return nls.localize('rootCommentsLabel', 'Comments for current workspace');
                        }
                        if (element instanceof ResourceWithCommentThreads) {
                            return nls.localize(
                                'resourceWithCommentThreadsLabel',
                                'Comments in {0}, full path {1}',
                                basename(element.resource),
                                element.resource.fsPath
                            );
                        }
                        if (element instanceof CommentNode) {
                            return this.getScreenReaderInfoForNode(element, true);
                        }
                        return '';
                    },
                    getWidgetAriaLabel(): string {
                        return COMMENTS_VIEW_TITLE.value;
                    }
                }
            })
        );

        this._register(
            this.tree.onDidOpen((e) => {
                this.openFile(e.element, e.editorOptions.pinned, e.editorOptions.preserveFocus, e.sideBySide);
            })
        );

        this._register(
            this.tree.onDidChangeModel(() => {
                this.updateSomeCommentsExpanded();
            })
        );
        this._register(
            this.tree.onDidChangeCollapseState(() => {
                this.updateSomeCommentsExpanded();
            })
        );
        this._register(this.tree.onDidFocus(() => this.commentsFocusedContextKey.set(true)));
        this._register(this.tree.onDidBlur(() => this.commentsFocusedContextKey.set(false)));
    }

    private openFile(element: unknown, pinned?: boolean, preserveFocus?: boolean, sideBySide?: boolean): void {
        if (!element) {
            return;
        }

        if (!(element instanceof ResourceWithCommentThreads || element instanceof CommentNode)) {
            return;
        }
        const threadToReveal =
            element instanceof ResourceWithCommentThreads ? element.commentThreads[0].thread : element.thread;
        const commentToReveal =
            element instanceof ResourceWithCommentThreads ? element.commentThreads[0].comment : undefined;
        return revealCommentThread(
            this.commentService,
            this.editorService,
            this.uriIdentityService,
            threadToReveal,
            commentToReveal,
            false,
            pinned,
            preserveFocus,
            sideBySide
        );
    }

    private refresh(): Promise<void> {
        if (!this.tree) {
            return Promise.resolve();
        }
        if (this.isVisible()) {
            this.hasCommentsContextKey.set(this.commentService.commentsModel.hasCommentThreads());
            this.cachedFilterStats = undefined;
            this.renderComments();

            if (this.tree.getSelection().length === 0 && this.commentService.commentsModel.hasCommentThreads()) {
                const firstComment = this.commentService.commentsModel.resourceCommentThreads[0].commentThreads[0];
                if (firstComment && this.tree.hasElement(firstComment)) {
                    this.tree.setFocus([firstComment]);
                    this.tree.setSelection([firstComment]);
                }
            }
        }
        return Promise.resolve();
    }

    private onAllCommentsChanged(e: IWorkspaceCommentThreadsEvent): void {
        this.cachedFilterStats = undefined;
        this.totalComments += e.commentThreads.length;

        this.refresh()?.catch(onUnexpectedError);
    }

    private onCommentsUpdated(e: ICommentThreadChangedEvent): void {
        this.cachedFilterStats = undefined;

        this.totalComments += e.added.length;
        this.totalComments -= e.removed.length;

        this.refresh()?.catch(onUnexpectedError);
    }

    private onDataProviderDeleted(_owner: string | undefined): void {
        this.cachedFilterStats = undefined;
        this.totalComments = 0;
        this.refresh()?.catch(onUnexpectedError);
    }

    private updateSomeCommentsExpanded() {
        this.someCommentsExpandedContextKey.set(this.isSomeCommentsExpanded());
    }

    public areAllCommentsExpanded(): boolean {
        if (!this.tree) {
            return false;
        }
        const navigator = this.tree.navigate();
        while (navigator.next()) {
            if (this.tree.isCollapsed(navigator.current())) {
                return false;
            }
        }
        return true;
    }

    public isSomeCommentsExpanded(): boolean {
        if (!this.tree) {
            return false;
        }
        const navigator = this.tree.navigate();
        while (navigator.next()) {
            if (!this.tree.isCollapsed(navigator.current())) {
                return true;
            }
        }
        return false;
    }
}
