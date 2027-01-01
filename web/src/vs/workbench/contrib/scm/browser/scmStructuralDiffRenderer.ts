/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $, append } from '@vswork/core/browser/dom.js';
import { HoverStyle } from '@vswork/ui/base/hover/hover.js';
import { IconLabel } from '@vswork/ui/base/iconLabel/iconLabel.js';
import { ICompressibleTreeRenderer } from '@vswork/ui/base/tree/objectTree.js';
import { ITreeNode } from '@vswork/ui/base/tree/tree.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { createMatches, FuzzyScore } from '@vswork/core/common/filters.js';
import { DisposableStore, IDisposable } from '@vswork/core/common/lifecycle.js';
import { ThemeIcon } from '@vswork/core/common/themables.js';
import { generateUuid } from '@vswork/core/common/uuid.js';
import { localize } from '@vswork/core/nls.js';
import { isDiffEditor } from '@vswork/editor/browser/editorBrowser.js';
import { ScrollType } from '@vswork/editor/common/editorCommon.js';
import { SymbolKinds } from '@vswork/editor/common/languages.js';
import { IEditorOptions, TextEditorSelectionSource } from '@vswork/platform/editor/common/editor.js';
import { IHoverService } from '@vswork/platform/hover/browser/hover.js';

import { DEFAULT_EDITOR_ASSOCIATION, IResourceDiffEditorInput } from '@/vs/workbench/common/editor.js';
import { IEditorService, SIDE_GROUP } from '@/vs/workbench/services/editor/common/editorService.js';
import {
    getSCMStructuralDiffAriaLabel,
    getSCMStructuralDiffChange,
    getSCMStructuralDiffChangeAnnotation,
    getSCMStructuralDiffLabel,
    getSCMStructuralDiffTarget,
    SCMStructuralDiffElement,
    SCMStructuralDiffNode
} from '@/vs/workbench/contrib/scm/common/scmStructuralDiff.js';
import '@vswork/editor/contrib/symbolIcons/browser/symbolIcons.js';
import '@/vs/workbench/contrib/scm/browser/media/scmStructuralDiff.css';

interface StructuralDiffTemplate extends IDisposable {
    readonly icon: HTMLElement;
    readonly label: IconLabel;
    readonly metadata: HTMLElement;
    readonly annotation: HTMLElement;
    readonly status: HTMLElement;
    readonly elementDisposables: DisposableStore;
}

export class SCMStructuralDiffRenderer implements ICompressibleTreeRenderer<
    SCMStructuralDiffElement<object>,
    FuzzyScore | void,
    StructuralDiffTemplate
> {
    static readonly TEMPLATE_ID = 'scmStructuralDiff';
    readonly templateId = SCMStructuralDiffRenderer.TEMPLATE_ID;
    private readonly hoverGroupId = generateUuid();

    constructor(@IHoverService private readonly hoverService: IHoverService) {}

    renderTemplate(container: HTMLElement): StructuralDiffTemplate {
        const disposables = new DisposableStore();
        const row = append(container, $('.resource.scm-structural-change'));
        const icon = append(row, $('.scm-structural-change-icon'));
        icon.setAttribute('aria-hidden', 'true');
        const label = disposables.add(new IconLabel(append(row, $('.name')), { supportHighlights: true }));
        const metadata = append(row, $('.scm-structural-change-metadata'));
        metadata.setAttribute('aria-hidden', 'true');
        const annotation = append(metadata, $('span.scm-structural-change-annotation'));
        const status = append(metadata, $('.scm-structural-change-status'));
        status.setAttribute('aria-hidden', 'true');
        const elementDisposables = disposables.add(new DisposableStore());
        return { icon, label, metadata, annotation, status, elementDisposables, dispose: () => disposables.dispose() };
    }

    renderElement(
        node: ITreeNode<SCMStructuralDiffElement<object>, FuzzyScore | void>,
        _index: number,
        template: StructuralDiffTemplate
    ): void {
        const element = node.element;
        const item =
            element.type === 'structuralDiff' ? (element.node.modifiedItem ?? element.node.originalItem) : undefined;
        const change = getSCMStructuralDiffChange(element);
        const annotation = getSCMStructuralDiffChangeAnnotation(element);
        template.elementDisposables.clear();
        template.icon.className = 'scm-structural-change-icon';
        template.icon.classList.add(
            ...ThemeIcon.asClassNameArray(item ? SymbolKinds.toIcon(item.kind) : Codicon.warning)
        );
        template.icon.classList.toggle('codicon-colored', !!item);
        template.label.setLabel(getSCMStructuralDiffLabel(element), item?.detail, {
            title: getSCMStructuralDiffAriaLabel(element),
            matches: createMatches(node.filterData as FuzzyScore | undefined),
            labelEscapeNewLines: true
        });
        template.annotation.textContent = annotation?.label ?? '';
        template.annotation.style.display = annotation ? '' : 'none';
        template.status.className = 'scm-structural-change-status';
        template.status.textContent = '';
        template.metadata.style.display = change ? '' : 'none';
        if (change) {
            template.status.textContent =
                change.type === 'added'
                    ? localize('structuralDiff.addedMarker', 'A')
                    : change.type === 'deleted'
                      ? localize('structuralDiff.deletedMarker', 'D')
                      : change.type === 'renamed'
                        ? localize('structuralDiff.renamedMarker', 'R')
                        : localize('structuralDiff.modifiedMarker', 'M');
            template.status.classList.add(change.type);
            template.elementDisposables.add(
                this.hoverService.setupDelayedHoverAtMouse(
                    template.metadata,
                    { content: annotation?.description ?? change.label, style: HoverStyle.Mouse },
                    { groupId: this.hoverGroupId }
                )
            );
        }
    }

    disposeElement(
        _node: ITreeNode<SCMStructuralDiffElement<object>, FuzzyScore | void>,
        _index: number,
        template: StructuralDiffTemplate
    ): void {
        template.elementDisposables.clear();
    }

    renderCompressedElements(): void {
        throw new Error('Structural change nodes cannot be compressed');
    }

    disposeTemplate(template: StructuralDiffTemplate): void {
        template.dispose();
    }
}

export function openSCMStructuralDiff(
    element: SCMStructuralDiffNode,
    options: IEditorOptions,
    editorService: IEditorService,
    isCurrent: () => boolean,
    sideBySide = false
): Promise<void> {
    return openStructuralDiff(
        element,
        {
            original: { resource: element.resource.multiDiffEditorOriginalUri! },
            modified: { resource: element.resource.multiDiffEditorModifiedUri! }
        },
        options,
        editorService,
        isCurrent,
        sideBySide
    );
}

/** Opens the diff of the file of a structural change in a text diff editor, and places the cursor at its first text change. */
export async function openStructuralDiff(
    element: SCMStructuralDiffNode<object>,
    diff: Omit<IResourceDiffEditorInput, 'options'>,
    options: IEditorOptions,
    editorService: IEditorService,
    isCurrent: () => boolean,
    sideBySide = false
): Promise<void> {
    if (!isCurrent()) {
        return;
    }
    const pane = await editorService.openEditor(
        { ...diff, options: { ...options, override: DEFAULT_EDITOR_ASSOCIATION.id } },
        sideBySide ? SIDE_GROUP : undefined
    );
    const control = pane?.getControl();
    if (!isDiffEditor(control) || !isCurrent()) {
        return;
    }
    const { side, range } = getSCMStructuralDiffTarget(element, control.renderSideBySide);
    const target = side === 'original' ? control.getOriginalEditor() : control.getModifiedEditor();
    target.setSelection(range, TextEditorSelectionSource.NAVIGATION);
    target.revealRangeInCenterIfOutsideViewport(range, ScrollType.Smooth);
    if (!options.preserveFocus) {
        target.focus();
    }
}
