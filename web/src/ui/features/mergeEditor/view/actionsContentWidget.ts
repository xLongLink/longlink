/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $, h, reset } from '@/vs/base/browser/dom.js';
import { renderLabelWithIcons } from '@/ui/base/iconLabel/iconLabels.js';
import { autorun, IObservable } from '@/vs/base/common/observable.js';
import { ICodeEditor, IViewZoneChangeAccessor } from '@/vs/editor/browser/editorBrowser.js';
import { FixedZoneWidget } from '@/ui/features/mergeEditor/view/fixedZoneWidget.js';
import type { IContentWidgetAction } from '@/vs/workbench/contrib/mergeEditor/browser/view/conflictActions.js';

export class ActionsContentWidget extends FixedZoneWidget {
    private readonly _domNode = h('div.merge-editor-conflict-actions').root;

    constructor(
        editor: ICodeEditor,
        viewZoneAccessor: IViewZoneChangeAccessor,
        afterLineNumber: number,
        height: number,

        className: string,
        items: IObservable<IContentWidgetAction[]>,
        viewZoneIdsToCleanUp: string[]
    ) {
        super(editor, viewZoneAccessor, afterLineNumber, height, viewZoneIdsToCleanUp);

        this.widgetDomNode.appendChild(this._domNode);

        this._domNode.classList.add(className);

        this._register(
            autorun((reader) => {
                /** @description update commands */
                const i = items.read(reader);
                this.setState(i);
            })
        );
    }

    private setState(items: IContentWidgetAction[]) {
        const children: HTMLElement[] = [];
        let isFirst = true;
        for (const item of items) {
            if (isFirst) {
                isFirst = false;
            } else {
                children.push($('span', undefined, '\u00a0|\u00a0'));
            }
            const title = renderLabelWithIcons(item.text);

            if (item.action) {
                children.push($('a', { title: item.tooltip, role: 'button', onclick: () => item.action!() }, ...title));
            } else {
                children.push($('span', { title: item.tooltip }, ...title));
            }
        }

        reset(this._domNode, ...children);
    }
}
