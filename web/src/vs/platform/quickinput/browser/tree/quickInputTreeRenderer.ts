/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as cssJs from '@vswork/core/browser/cssValue.js';
import * as dom from '@vswork/core/browser/dom.js';
import { IManagedHoverTooltipMarkdownString } from '@vswork/ui/base/hover/hover.js';
import { IHoverDelegate } from '@vswork/ui/base/hover/hoverDelegate.js';
import { IconLabel } from '@vswork/ui/base/iconLabel/iconLabel.js';
import {
    createToggleActionViewItemProvider,
    IToggleStyles,
    TriStateCheckbox
} from '@vswork/ui/base/toggle/toggle.js';
import { ToolBar } from '@vswork/ui/base/toolbar/toolbar.js';
import { ITreeElementRenderDetails, ITreeNode, ITreeRenderer } from '@vswork/ui/base/tree/tree.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { Disposable, DisposableStore } from '@vswork/core/common/lifecycle.js';
import { escape } from '@vswork/core/common/strings.js';
import { URI } from '@vswork/core/common/uri.js';

import { IContextMenuService } from '@/vs/platform/contextview/browser/contextView.js';
import { defaultCheckboxStyles } from '@/vs/platform/theme/browser/defaultStyles.js';
import { asCssVariable } from '@/vs/platform/theme/common/colorUtils.js';
import { isDark } from '@/vs/platform/theme/common/theme.js';
import { IThemeService } from '@/vs/platform/theme/common/themeService.js';
import { IQuickTreeCheckboxEvent, IQuickTreeItem, IQuickTreeItemButtonEvent } from '@/vs/platform/quickinput/common/quickInput.js';
import { quickInputButtonsToActionArrays } from '@/vs/platform/quickinput/browser/quickInputUtils.js';
import { IQuickTreeFilterData } from '@/vs/platform/quickinput/browser/tree/quickInputTree.js';

const $ = dom.$;

export interface IQuickTreeTemplateData {
    entry: HTMLElement;
    checkbox: TriStateCheckbox;
    icon: HTMLElement;
    label: IconLabel;
    actionBar: ToolBar;
    toDisposeElement: DisposableStore;
    toDisposeTemplate: DisposableStore;
}

export class QuickInputCheckboxStateHandler<T> extends Disposable {
    private readonly _onDidChangeCheckboxState = this._register(new Emitter<{ item: T; checked: boolean | 'mixed' }>());
    public readonly onDidChangeCheckboxState = this._onDidChangeCheckboxState.event;

    public setCheckboxState(node: T, checked: boolean | 'mixed') {
        this._onDidChangeCheckboxState.fire({ item: node, checked });
    }
}

export class QuickInputTreeRenderer<T extends IQuickTreeItem>
    extends Disposable
    implements ITreeRenderer<T, IQuickTreeFilterData, IQuickTreeTemplateData>
{
    static readonly ID = 'quickInputTreeElement';
    templateId = QuickInputTreeRenderer.ID;

    private readonly _onDidDisposeFocusedElement = this._register(new Emitter<void>());

    /**
     * This event is emitted when the renderer disposes an element that has focus.
     * This allows the list to re-focus itself and prevent focus from being lost
     * (potentially causing quickinput to dismiss itself) when an element is
     * removed while focused.
     */
    public readonly onDidDisposeFocusedElement = this._onDidDisposeFocusedElement.event;

    constructor(
        private readonly _hoverDelegate: IHoverDelegate | undefined,
        private readonly _buttonTriggeredEmitter: Emitter<IQuickTreeItemButtonEvent<T>>,
        private readonly onCheckedEvent: Event<IQuickTreeCheckboxEvent<T>>,
        private readonly _checkboxStateHandler: QuickInputCheckboxStateHandler<T>,
        private readonly _toggleStyles: IToggleStyles,
        @IContextMenuService
        private readonly _contextMenuService: IContextMenuService,
        @IThemeService private readonly _themeService: IThemeService
    ) {
        super();
    }

    renderTemplate(container: HTMLElement): IQuickTreeTemplateData {
        const store = new DisposableStore();

        // Main entry container
        const entry = dom.append(container, $('.quick-input-tree-entry'));

        const checkbox = store.add(new TriStateCheckbox('', false, { ...defaultCheckboxStyles, size: 15 }));
        entry.appendChild(checkbox.domNode);

        const checkboxLabel = dom.append(entry, $('label.quick-input-tree-label'));
        const rows = dom.append(checkboxLabel, $('.quick-input-tree-rows'));
        const row1 = dom.append(rows, $('.quick-input-tree-row'));
        const icon = dom.prepend(row1, $('.quick-input-tree-icon'));
        const label = store.add(
            new IconLabel(row1, {
                supportHighlights: true,
                supportDescriptionHighlights: true,
                supportIcons: true,
                hoverDelegate: this._hoverDelegate
            })
        );
        const actionBar = store.add(
            new ToolBar(entry, this._contextMenuService, {
                actionViewItemProvider: createToggleActionViewItemProvider(this._toggleStyles),
                hoverDelegate: this._hoverDelegate,
                icon: true,
                label: false
            })
        );
        actionBar.getElement().classList.add('quick-input-tree-entry-action-bar');
        return {
            toDisposeTemplate: store,
            entry,
            checkbox,
            icon,
            label,
            actionBar,
            toDisposeElement: new DisposableStore()
        };
    }

    renderElement(
        node: ITreeNode<T, IQuickTreeFilterData>,
        _index: number,
        templateData: IQuickTreeTemplateData,
        _details?: ITreeElementRenderDetails
    ): void {
        const store = templateData.toDisposeElement;
        const quickTreeItem = node.element;

        // Checkbox
        if (quickTreeItem.pickable === false) {
            // Hide checkbox for non-pickable items
            templateData.checkbox.domNode.style.display = 'none';
        } else {
            const checkbox = templateData.checkbox;
            checkbox.domNode.style.display = '';
            checkbox.checked = quickTreeItem.checked ?? false;
            store.add(
                Event.filter(
                    this.onCheckedEvent,
                    (e) => e.item === quickTreeItem
                )((e) => (checkbox.checked = e.checked))
            );
            if (quickTreeItem.disabled) {
                checkbox.disable();
            }
            store.add(
                checkbox.onChange((_e) => this._checkboxStateHandler.setCheckboxState(quickTreeItem, checkbox.checked))
            );
        }

        // Icon
        if (quickTreeItem.iconPath) {
            const icon = isDark(this._themeService.getColorTheme().type)
                ? quickTreeItem.iconPath.dark
                : (quickTreeItem.iconPath.light ?? quickTreeItem.iconPath.dark);
            const iconUrl = URI.revive(icon);
            templateData.icon.className = 'quick-input-tree-icon';
            templateData.icon.style.backgroundImage = cssJs.asCSSUrl(iconUrl);
        } else {
            templateData.icon.style.backgroundImage = '';
            templateData.icon.className = quickTreeItem.iconClass
                ? `quick-input-tree-icon ${quickTreeItem.iconClass}`
                : '';
        }
        templateData.icon.style.color = quickTreeItem.iconColor ? asCssVariable(quickTreeItem.iconColor.id) : '';

        const { labelHighlights: matches, descriptionHighlights: descriptionMatches } = node.filterData || {};

        // Label and Description
        let descriptionTitle: IManagedHoverTooltipMarkdownString | undefined;
        // NOTE: If we bring back quick tool tips, we need to check that here like we do in the QuickInputListRenderer
        if (quickTreeItem.description) {
            descriptionTitle = {
                markdown: { value: escape(quickTreeItem.description), supportThemeIcons: true },
                markdownNotSupportedFallback: quickTreeItem.description
            };
        }
        templateData.label.setLabel(quickTreeItem.label, quickTreeItem.description, {
            matches,
            descriptionMatches,
            extraClasses: quickTreeItem.iconClasses,
            italic: quickTreeItem.italic,
            strikethrough: quickTreeItem.strikethrough,
            labelEscapeNewLines: true,
            descriptionTitle
        });

        // Action Bar
        const buttons = quickTreeItem.buttons;
        if (buttons && buttons.length) {
            const { primary, secondary } = quickInputButtonsToActionArrays(buttons, 'quick-input-tree', (button) =>
                this._buttonTriggeredEmitter.fire({ item: quickTreeItem, button })
            );
            templateData.actionBar.setActions(primary, secondary);
            templateData.entry.classList.add('has-actions');
        } else {
            templateData.actionBar.setActions([]);
            templateData.entry.classList.remove('has-actions');
        }
    }

    disposeElement(
        _element: ITreeNode<T, IQuickTreeFilterData>,
        _index: number,
        templateData: IQuickTreeTemplateData,
        _details?: ITreeElementRenderDetails
    ): void {
        if (dom.isAncestorOfActiveElement(templateData.entry)) {
            this._onDidDisposeFocusedElement.fire();
        }
        templateData.toDisposeElement.clear();
        templateData.actionBar.setActions([]);
    }

    disposeTemplate(templateData: IQuickTreeTemplateData): void {
        templateData.toDisposeElement.dispose();
        templateData.toDisposeTemplate.dispose();
    }
}
