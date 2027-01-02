<!-- SPDX-License-Identifier: MIT -->
<svelte:options customElement={{ shadow: 'none' }} />

<script lang="ts">
    import { onMount } from 'svelte';

    import { defaultListStyles } from '@/platform/theme/browser/defaultStyles.js';
    import { ObjectTree } from '@/ui/base/tree/objectTree.js';
    import type { IObjectTreeElement, ITreeRenderer } from '@/ui/base/tree/tree.js';
    import type { TreeItem } from '@/ui/index';
    let { label, items }: { label: string; items: readonly TreeItem[] } = $props();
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

    let container: HTMLDivElement;
    let tree = $state.raw<ObjectTree<TreeItem>>();
    onMount(() => {
        $host().classList.add('x:block', 'x:h-full');
        const widget = new ObjectTree<TreeItem>(
            'x-tree',
            container,
            { getHeight: () => 22, getTemplateId: () => renderer.templateId },
            [renderer],
            {
                multipleSelectionSupport: false,
                identityProvider: { getId: (item) => item.id },
                keyboardNavigationLabelProvider: { getKeyboardNavigationLabel: (item) => item.label },
                accessibilityProvider: { getWidgetAriaLabel: () => label, getAriaLabel: (item) => item.label }
            }
        );
        widget.style(defaultListStyles);
        widget.onDidChangeSelection(({ elements }) => {
            $host().dispatchEvent(new CustomEvent('change', { detail: elements[0], bubbles: true }));
        });
        const resize = new ResizeObserver(() => widget.layout());
        resize.observe(container);
        tree = widget;
        return () => {
            resize.disconnect();
            widget.dispose();
        };
    });
    $effect(() => {
        if (tree) tree.ariaLabel = label;
    });
    $effect(() => {
        tree?.setChildren(null, nodes(items));
    });
</script>

<div bind:this={container} class="x:h-full x:min-h-24"></div>
