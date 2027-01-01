/* SPDX-License-Identifier: MIT */

import { html } from '@vswork/core/browser/lit.js';
import { defaultListStyles } from '@vswork/platform/theme/browser/defaultStyles.js';
import { ObjectTree } from '@vswork/ui/base/tree/objectTree.js';
import type { IObjectTreeElement, ITreeRenderer } from '@vswork/ui/base/tree/tree.js';

import { EditorElement } from '@/ui/element.js';

export interface TreeItem {
    id: string;
    label: string;
    children?: readonly TreeItem[];
}

function nodes(items: readonly TreeItem[]): IObjectTreeElement<TreeItem>[] {
    return items.map((element) => ({ element, children: element.children && nodes(element.children) }));
}

const renderer: ITreeRenderer<TreeItem, void, HTMLElement> = {
    templateId: 'label',
    renderTemplate: (container) => container,
    renderElement(node, _index, container) {
        container.textContent = node.element.label;
    },
    disposeTemplate() {}
};

export class Tree extends EditorElement {
    static override properties = { label: { type: String }, items: { attribute: false } };
    declare label: string;
    items: readonly TreeItem[] = [];
    private tree?: ObjectTree<TreeItem>;
    private readonly resize = new ResizeObserver(() => this.tree?.layout());

    override connectedCallback() {
        super.connectedCallback();
        this.classList.add('x:block', 'x:h-full');
        this.requestUpdate();
    }

    override disconnectedCallback() {
        this.resize.disconnect();
        this.tree?.dispose();
        this.tree = undefined;
        super.disconnectedCallback();
    }

    protected override render() {
        return html`<div class="x:h-full x:min-h-24"></div>`;
    }

    protected override updated(changed: Map<PropertyKey, unknown>) {
        if (!this.isConnected) return;
        const refresh = !this.tree || changed.has('items');
        if (!this.tree) {
            const container = this.querySelector('div')!;
            this.tree = new ObjectTree<TreeItem>(
                'x-tree',
                container,
                { getHeight: () => 22, getTemplateId: () => renderer.templateId },
                [renderer],
                {
                    multipleSelectionSupport: false,
                    identityProvider: { getId: (item) => item.id },
                    keyboardNavigationLabelProvider: { getKeyboardNavigationLabel: (item) => item.label },
                    accessibilityProvider: { getWidgetAriaLabel: () => this.label, getAriaLabel: (item) => item.label }
                }
            );
            this.tree.style(defaultListStyles);
            this.tree.onDidChangeSelection(({ elements }) => {
                this.dispatchEvent(new CustomEvent('change', { detail: elements[0], bubbles: true }));
            });
            this.resize.observe(container);
        }
        this.tree.ariaLabel = this.label;
        if (refresh) this.tree.setChildren(null, nodes(this.items));
    }
}

customElements.define('x-tree', Tree);
