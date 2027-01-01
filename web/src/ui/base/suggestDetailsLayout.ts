/* SPDX-License-Identifier: MIT */

import { computePosition, flip, type Placement, type Side } from '@/ui/base/floating.js';
import type { IRect } from '@/vs/base/common/layout.js';

type Size = Pick<IRect, 'width' | 'height'>;

export interface SuggestLayoutInfo {
    lineHeight: number;
    borderWidth: number;
    borderHeight: number;
    verticalPadding: number;
    horizontalPadding: number;
}

export async function suggestDetailsLayout(
    anchor: IRect,
    size: Size,
    viewport: Size,
    info: SuggestLayoutInfo,
    sides: readonly Side[],
    preferTop: boolean
) {
    const { borderWidth, borderHeight, verticalPadding, horizontalPadding } = info;
    const placements = sides.map<Placement>((side) => `${side}-start`);
    const reference = { x: anchor.left, y: anchor.top, width: anchor.width, height: anchor.height };
    const floating = { x: 0, y: 0, width: size.width, height: size.height };
    // Both overlays measure in viewport pixels before their resizable element has been laid out.
    const { placement, x, y } = await computePosition(reference, floating, {
        placement: placements[0],
        platform: {
            getElementRects: () => ({ reference, floating }),
            getClippingRect: () => ({ x: 0, y: 0, width: viewport.width, height: viewport.height }),
            getDimensions: () => size
        },
        middleware: [
            flip({
                fallbackPlacements: placements.slice(1),
                crossAxis: false,
                padding: {
                    left: horizontalPadding + borderWidth,
                    right: horizontalPadding + borderWidth,
                    top: verticalPadding,
                    bottom: verticalPadding
                }
            })
        ]
    });

    const right = placement === 'right-start';
    const left = placement === 'left-start';
    const above = placement === 'top-start';
    const beside = left || right;
    const down = viewport.height - anchor.top - borderHeight - verticalPadding;
    const up = anchor.top + anchor.height - borderHeight - verticalPadding;
    const preferredSpace = preferTop ? down : up;
    const alignTop = beside ? (preferredSpace >= size.height ? preferTop : down > up) : !above;
    const availableWidth = right ? viewport.width - x : anchor.left;
    const maxWidth = Math.max(
        0,
        beside ? availableWidth - horizontalPadding - borderWidth : anchor.width - borderHeight
    );
    const verticalSpace = (above ? anchor.top : viewport.height - y) - verticalPadding;
    const maxHeight = Math.max(0, beside ? (alignTop ? down : up) : verticalSpace);
    const minWidth = beside ? Math.min(220, maxWidth) : maxWidth;
    const minHeight = Math.min(2 * info.lineHeight, maxHeight);
    const width = Math.max(minWidth, Math.min(maxWidth, size.width));
    const height = Math.max(minHeight, Math.min(maxHeight, size.height));
    let top = above ? anchor.top - height + borderWidth : y - borderWidth;
    let panelLeft = x;
    if (beside) {
        top = alignTop ? y : y - Math.max(0, height + borderHeight - anchor.height);
        panelLeft = (left ? anchor.left - width : x) - borderWidth;
    }
    return { top, left: panelLeft, minWidth, minHeight, maxWidth, maxHeight, width, height, right, alignTop };
}
