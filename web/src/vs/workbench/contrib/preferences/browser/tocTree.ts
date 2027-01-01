/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as DOM from '@vswork/core/browser/dom.js';
import * as domStylesheetsJs from '@vswork/core/browser/domStylesheets.js';
import { IListVirtualDelegate } from '@vswork/ui/base/list/list.js';
import { DefaultStyleController, IListAccessibilityProvider } from '@vswork/ui/base/list/listWidget.js';
import { RenderIndentGuides } from '@vswork/ui/base/tree/abstractTree.js';
import { ITreeElement, ITreeNode, ITreeRenderer } from '@vswork/ui/base/tree/tree.js';
import { Iterable } from '@vswork/core/common/iterator.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { localize } from '@vswork/core/nls.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IHoverService } from '@vswork/platform/hover/browser/hover.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import {
    IListService,
    IWorkbenchObjectTreeOptions,
    WorkbenchObjectTree
} from '@vswork/platform/list/browser/listService.js';
import { getListStyles } from '@vswork/platform/theme/browser/defaultStyles.js';
import { editorBackground, focusBorder } from '@vswork/platform/theme/common/colorRegistry.js';

import { IWorkbenchEnvironmentService } from '@/vs/workbench/services/environment/common/environmentService.js';
import { settingsHeaderForeground, settingsHeaderHoverForeground } from '@/vs/workbench/contrib/preferences/common/settingsEditorColorRegistry.js';
import { SettingsTreeFilter } from '@/vs/workbench/contrib/preferences/browser/settingsTree.js';
import {
    ISettingsEditorViewState,
    SearchResultModel,
    SettingsTreeElement,
    SettingsTreeGroupElement,
    SettingsTreeSettingElement
} from '@/vs/workbench/contrib/preferences/browser/settingsTreeModels.js';

const $ = DOM.$;

export class TOCTreeModel {
    private _currentSearchModel: SearchResultModel | null = null;
    private _settingsTreeRoot!: SettingsTreeGroupElement;

    constructor(
        private _viewState: ISettingsEditorViewState,
        @IWorkbenchEnvironmentService
        private environmentService: IWorkbenchEnvironmentService
    ) {}

    get settingsTreeRoot(): SettingsTreeGroupElement {
        return this._settingsTreeRoot;
    }

    set settingsTreeRoot(value: SettingsTreeGroupElement) {
        this._settingsTreeRoot = value;
        this.update();
    }

    get currentSearchModel(): SearchResultModel | null {
        return this._currentSearchModel;
    }

    set currentSearchModel(model: SearchResultModel | null) {
        this._currentSearchModel = model;
        this.update();
    }

    get children(): SettingsTreeElement[] {
        return this._settingsTreeRoot.children;
    }

    update(): void {
        if (this._settingsTreeRoot) {
            this.updateGroupCount(this._settingsTreeRoot);
        }
    }

    private updateGroupCount(group: SettingsTreeGroupElement): void {
        group.children.forEach((child) => {
            if (child instanceof SettingsTreeGroupElement) {
                this.updateGroupCount(child);
            }
        });

        const childCount = group.children
            .filter((child) => child instanceof SettingsTreeGroupElement)
            .reduce((acc, cur) => acc + cur.count!, 0);

        group.count = childCount + this.getGroupCount(group);
    }

    private getGroupCount(group: SettingsTreeGroupElement): number {
        return group.children.filter((child) => {
            if (!(child instanceof SettingsTreeSettingElement)) {
                return false;
            }

            if (this._currentSearchModel && !this._currentSearchModel.root.containsSetting(child.setting.key)) {
                return false;
            }

            // Check everything that the SettingsFilter checks except whether it's filtered by a category
            const isRemote = !!this.environmentService.remoteAuthority;
            return (
                child.matchesScope(this._viewState.settingsTarget, isRemote) &&
                child.matchesAllTags(this._viewState.tagFilters) &&
                child.matchesAnyFeature(this._viewState.featureFilters) &&
                child.matchesAnyExtension(this._viewState.extensionFilters) &&
                child.matchesAnyId(this._viewState.idFilters)
            );
        }).length;
    }
}

const TOC_ENTRY_TEMPLATE_ID = 'settings.toc.entry';

interface ITOCEntryTemplate {
    labelElement: HTMLElement;
    countElement: HTMLElement;
    elementDisposables: DisposableStore;
}

export class TOCRenderer implements ITreeRenderer<SettingsTreeGroupElement, never, ITOCEntryTemplate> {
    templateId = TOC_ENTRY_TEMPLATE_ID;

    constructor(private readonly _hoverService: IHoverService) {}

    renderTemplate(container: HTMLElement): ITOCEntryTemplate {
        return {
            labelElement: DOM.append(container, $('.settings-toc-entry')),
            countElement: DOM.append(container, $('.settings-toc-count')),
            elementDisposables: new DisposableStore()
        };
    }

    renderElement(node: ITreeNode<SettingsTreeGroupElement>, index: number, template: ITOCEntryTemplate): void {
        template.elementDisposables.clear();

        const element = node.element;
        const count = element.count;
        const label = element.label;

        template.labelElement.textContent = label;
        template.elementDisposables.add(
            this._hoverService.setupDelayedHover(template.labelElement, { content: label })
        );

        if (count) {
            template.countElement.textContent = ` (${count})`;
        } else {
            template.countElement.textContent = '';
        }
    }

    disposeTemplate(templateData: ITOCEntryTemplate): void {
        templateData.elementDisposables.dispose();
    }
}

class TOCTreeDelegate implements IListVirtualDelegate<SettingsTreeElement> {
    getTemplateId(_element: SettingsTreeElement): string {
        return TOC_ENTRY_TEMPLATE_ID;
    }

    getHeight(_element: SettingsTreeElement): number {
        return 22;
    }
}

export function createTOCIterator(
    model: TOCTreeModel | SettingsTreeGroupElement,
    tree: TOCTree
): Iterable<ITreeElement<SettingsTreeGroupElement>> {
    const groupChildren = <SettingsTreeGroupElement[]>(
        model.children.filter((c) => c instanceof SettingsTreeGroupElement)
    );

    return Iterable.map(groupChildren, (g) => {
        const hasGroupChildren = g.children.some((c) => c instanceof SettingsTreeGroupElement);

        return {
            element: g,
            collapsed: undefined,
            collapsible: hasGroupChildren,
            children: g instanceof SettingsTreeGroupElement ? createTOCIterator(g, tree) : undefined
        };
    });
}

class SettingsAccessibilityProvider implements IListAccessibilityProvider<SettingsTreeGroupElement> {
    getWidgetAriaLabel(): string {
        return localize(
            { key: 'settingsTOC', comment: ['A label for the table of contents for the full settings list'] },
            'Settings Table of Contents'
        );
    }

    getAriaLabel(element: SettingsTreeElement): string {
        if (!element) {
            return '';
        }

        if (element instanceof SettingsTreeGroupElement) {
            return localize('groupRowAriaLabel', '{0}, group', element.label);
        }

        return '';
    }

    getAriaLevel(element: SettingsTreeGroupElement): number {
        let i = 1;
        while (element instanceof SettingsTreeGroupElement && element.parent) {
            i++;
            element = element.parent;
        }

        return i;
    }
}

export class TOCTree extends WorkbenchObjectTree<SettingsTreeGroupElement> {
    constructor(
        container: HTMLElement,
        viewState: ISettingsEditorViewState,
        @IContextKeyService contextKeyService: IContextKeyService,
        @IListService listService: IListService,
        @IConfigurationService configurationService: IConfigurationService,
        @IHoverService hoverService: IHoverService,
        @IInstantiationService instantiationService: IInstantiationService
    ) {
        // test open mode

        const filter = instantiationService.createInstance(SettingsTreeFilter, viewState, false);
        const options: IWorkbenchObjectTreeOptions<SettingsTreeGroupElement, void> = {
            filter,
            multipleSelectionSupport: false,
            identityProvider: {
                getId(e) {
                    return e.id;
                }
            },
            styleController: (id) => new DefaultStyleController(domStylesheetsJs.createStyleSheet(container), id),
            accessibilityProvider: instantiationService.createInstance(SettingsAccessibilityProvider),
            collapseByDefault: true,
            horizontalScrolling: false,
            hideTwistiesOfChildlessElements: true,
            renderIndentGuides: RenderIndentGuides.None
        };

        super(
            'SettingsTOC',
            container,
            new TOCTreeDelegate(),
            [new TOCRenderer(hoverService)],
            options,
            instantiationService,
            contextKeyService,
            listService,
            configurationService
        );

        this.style(
            getListStyles({
                listBackground: editorBackground,
                listFocusOutline: focusBorder,
                listActiveSelectionBackground: editorBackground,
                listActiveSelectionForeground: settingsHeaderForeground,
                listFocusAndSelectionBackground: editorBackground,
                listFocusAndSelectionForeground: settingsHeaderForeground,
                listFocusBackground: editorBackground,
                listFocusForeground: settingsHeaderHoverForeground,
                listHoverForeground: settingsHeaderHoverForeground,
                listHoverBackground: editorBackground,
                listInactiveSelectionBackground: editorBackground,
                listInactiveSelectionForeground: settingsHeaderForeground,
                listInactiveFocusBackground: editorBackground,
                listInactiveFocusOutline: editorBackground,
                treeIndentGuidesStroke: undefined,
                treeInactiveIndentGuidesStroke: undefined
            })
        );
    }
}
