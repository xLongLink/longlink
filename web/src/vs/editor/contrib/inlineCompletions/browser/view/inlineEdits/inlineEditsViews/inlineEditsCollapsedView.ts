/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { n } from '@vswork/core/browser/dom.js';
import { Event } from '@vswork/core/common/event.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { constObservable, derived, IObservable } from '@vswork/core/common/observable.js';
import { IAccessibilityService } from '@vswork/platform/accessibility/common/accessibility.js';
import { asCssVariable } from '@vswork/platform/theme/common/colorUtils.js';

import { ICodeEditor } from '@/vs/editor/browser/editorBrowser.js';
import { ObservableCodeEditor, observableCodeEditor } from '@/vs/editor/browser/observableCodeEditor.js';
import { Point } from '@/vs/editor/common/core/2d/point.js';
import { singleTextRemoveCommonPrefix } from '@/vs/editor/contrib/inlineCompletions/browser/model/singleTextEditHelpers.js';
import { IInlineEditsView } from '@/vs/editor/contrib/inlineCompletions/browser/view/inlineEdits/inlineEditsViewInterface.js';
import { InlineEditWithChanges } from '@/vs/editor/contrib/inlineCompletions/browser/view/inlineEdits/inlineEditWithChanges.js';
import { inlineEditIndicatorPrimaryBorder } from '@/vs/editor/contrib/inlineCompletions/browser/view/inlineEdits/theme.js';
import { getEditorValidOverlayRect, PathBuilder, rectToProps } from '@/vs/editor/contrib/inlineCompletions/browser/view/inlineEdits/utils/utils.js';

export class InlineEditsCollapsedView extends Disposable implements IInlineEditsView {
    readonly onDidClick = Event.None;

    private readonly _editorObs: ObservableCodeEditor;
    private readonly _iconRef = n.ref<SVGElement>();

    readonly isVisible: IObservable<boolean>;

    constructor(
        private readonly _editor: ICodeEditor,
        private readonly _edit: IObservable<InlineEditWithChanges | undefined>,
        @IAccessibilityService
        private readonly _accessibilityService: IAccessibilityService
    ) {
        super();

        this._editorObs = observableCodeEditor(this._editor);

        const firstEdit = this._edit.map((inlineEdit) => inlineEdit?.edit?.replacements[0] ?? null);

        const startPosition = firstEdit.map((edit) =>
            edit ? singleTextRemoveCommonPrefix(edit, this._editor.getModel()!).range.getStartPosition() : null
        );
        const observedStartPoint = this._editorObs.observePosition(startPosition, this._store);
        const startPoint = derived<Point | null>((reader) => {
            const point = observedStartPoint.read(reader);
            if (!point) {
                return null;
            }

            const contentLeft = this._editorObs.layoutInfoContentLeft.read(reader);
            const scrollLeft = this._editorObs.scrollLeft.read(reader);
            return new Point(contentLeft + point.x - scrollLeft, point.y);
        });

        const overlayElement = n
            .div(
                {
                    class: 'inline-edits-collapsed-view',
                    style: { position: 'absolute', overflow: 'visible', top: '0px', left: '0px', display: 'block' }
                },
                [[this.getCollapsedIndicator(startPoint)]]
            )
            .keepUpdated(this._store).element;

        this._register(
            this._editorObs.createOverlayWidget({
                domNode: overlayElement,
                position: constObservable(null),
                allowEditorOverflow: false,
                minContentWidthInPx: constObservable(0)
            })
        );

        this.isVisible = this._edit.map((inlineEdit, reader) => !!inlineEdit && startPoint.read(reader) !== null);
    }

    public triggerAnimation(): Promise<Animation> {
        if (this._accessibilityService.isMotionReduced()) {
            return new Animation(null, null).finished;
        }

        // PULSE ANIMATION:
        const animation = this._iconRef.element.animate(
            [
                { offset: 0.0, transform: 'translateY(-3px)' },
                { offset: 0.2, transform: 'translateY(1px)' },
                { offset: 0.36, transform: 'translateY(-1px)' },
                { offset: 0.52, transform: 'translateY(1px)' },
                { offset: 0.68, transform: 'translateY(-1px)' },
                { offset: 0.84, transform: 'translateY(1px)' },
                { offset: 1.0, transform: 'translateY(0px)' }
            ],
            { duration: 2000 }
        );

        return animation.finished;
    }

    private getCollapsedIndicator(startPoint: IObservable<Point | null>) {
        const contentLeft = this._editorObs.layoutInfoContentLeft;
        const startPointTranslated = startPoint.map((p, reader) => (p ? p.deltaX(-contentLeft.read(reader)) : null));
        const iconPath = this.createIconPath(startPointTranslated);

        return n.svg(
            {
                class: 'collapsedView',
                ref: this._iconRef,
                style: {
                    position: 'absolute',
                    ...rectToProps((r) => getEditorValidOverlayRect(this._editorObs).read(r)),
                    overflow: 'hidden',
                    pointerEvents: 'none'
                }
            },
            [
                n.svgElem('path', {
                    class: 'collapsedViewPath',
                    d: iconPath,
                    fill: asCssVariable(inlineEditIndicatorPrimaryBorder)
                })
            ]
        );
    }

    private createIconPath(indicatorPoint: IObservable<Point | null>): IObservable<string> {
        const width = 6;
        const triangleHeight = 3;
        const baseHeight = 1;

        return indicatorPoint.map((point) => {
            if (!point) {
                return new PathBuilder().build();
            }
            const baseTopLeft = point.deltaX(-width / 2).deltaY(-baseHeight);
            const baseTopRight = baseTopLeft.deltaX(width);
            const baseBottomLeft = baseTopLeft.deltaY(baseHeight);
            const baseBottomRight = baseTopRight.deltaY(baseHeight);
            const triangleBottomCenter = baseBottomLeft.deltaX(width / 2).deltaY(triangleHeight);
            return new PathBuilder()
                .moveTo(baseTopLeft)
                .lineTo(baseTopRight)
                .lineTo(baseBottomRight)
                .lineTo(triangleBottomCenter)
                .lineTo(baseBottomLeft)
                .lineTo(baseTopLeft)
                .build();
        });
    }

    readonly isHovered = constObservable(false);
}
