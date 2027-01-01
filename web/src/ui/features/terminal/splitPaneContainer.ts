/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IView, Orientation, Sizing, SplitView } from '@/ui/base/splitview/splitview.js';
import { Event } from '@/vs/base/common/event.js';
import { Disposable, DisposableStore } from '@/vs/base/common/lifecycle.js';
import { isNumber } from '@/vs/base/common/types.js';
import { Direction, ITerminalInstance } from '@/vs/workbench/contrib/terminal/browser/terminal.js';

const splitPaneMinSize = 80;

export class SplitPaneContainer extends Disposable {
    static createElement(): HTMLElement {
        const element = document.createElement('div');
        element.className = 'terminal-group';
        return element;
    }

    private _height: number;
    private _width: number;
    private _splitView!: SplitView;
    private readonly _splitViewDisposables = this._register(new DisposableStore());
    private _children: SplitPane[] = [];
    private _terminalToPane: Map<ITerminalInstance, SplitPane> = new Map();

    private _onDidChange: Event<number | undefined> = Event.None;
    get onDidChange(): Event<number | undefined> {
        return this._onDidChange;
    }

    constructor(
        private _container: HTMLElement,
        public orientation: Orientation
    ) {
        super();
        this._width = this._container.offsetWidth;
        this._height = this._container.offsetHeight;
        this._createSplitView();
        this._splitView.layout(this.orientation === Orientation.HORIZONTAL ? this._width : this._height);
    }

    private _createSplitView(): void {
        this._splitViewDisposables.clear();
        this._splitView = new SplitView(this._container, { orientation: this.orientation });
        this._splitViewDisposables.add(this._splitView);
        this._splitViewDisposables.add(this._splitView.onDidSashReset(() => this._splitView.distributeViewSizes()));
    }

    split(instance: ITerminalInstance, index: number): void {
        this._addChild(instance, index);
    }

    resizePane(index: number, direction: Direction, amount: number): void {
        // Only resize when there is more than one pane
        if (this._children.length <= 1) {
            return;
        }

        // Get sizes
        const sizes: number[] = [];
        for (let i = 0; i < this._splitView.length; i++) {
            sizes.push(this._splitView.getViewSize(i));
        }

        // Remove size from right pane, unless index is the last pane in which case use left pane
        const isSizingEndPane = index !== this._children.length - 1;
        const indexToChange = isSizingEndPane ? index + 1 : index - 1;
        if (isSizingEndPane && direction === Direction.Left) {
            amount *= -1;
        } else if (!isSizingEndPane && direction === Direction.Right) {
            amount *= -1;
        } else if (isSizingEndPane && direction === Direction.Up) {
            amount *= -1;
        } else if (!isSizingEndPane && direction === Direction.Down) {
            amount *= -1;
        }

        // Ensure the size is not reduced beyond the minimum, otherwise weird things can happen
        if (sizes[index] + amount < splitPaneMinSize) {
            amount = splitPaneMinSize - sizes[index];
        } else if (sizes[indexToChange] - amount < splitPaneMinSize) {
            amount = sizes[indexToChange] - splitPaneMinSize;
        }

        // Apply the size change
        sizes[index] += amount;
        sizes[indexToChange] -= amount;
        for (let i = 0; i < this._splitView.length - 1; i++) {
            this._splitView.resizeView(i, sizes[i]);
        }
    }

    resizePanes(relativeSizes: number[]): void {
        if (this._children.length <= 1) {
            return;
        }

        // assign any extra size to last terminal
        relativeSizes[relativeSizes.length - 1] +=
            1 - relativeSizes.reduce((totalValue, currentValue) => totalValue + currentValue, 0);
        let totalSize = 0;
        for (let i = 0; i < this._splitView.length; i++) {
            totalSize += this._splitView.getViewSize(i);
        }
        for (let i = 0; i < this._splitView.length; i++) {
            this._splitView.resizeView(i, totalSize * relativeSizes[i]);
        }
    }

    getPaneSize(instance: ITerminalInstance): number {
        const paneForInstance = this._terminalToPane.get(instance);
        if (!paneForInstance) {
            return 0;
        }

        const index = this._children.indexOf(paneForInstance);
        return this._splitView.getViewSize(index);
    }

    private _addChild(instance: ITerminalInstance, index: number): void {
        const child = new SplitPane(instance, this.orientation === Orientation.HORIZONTAL ? this._height : this._width);
        child.orientation = this.orientation;
        if (isNumber(index)) {
            this._children.splice(index, 0, child);
        } else {
            this._children.push(child);
        }
        this._terminalToPane.set(instance, this._children[this._children.indexOf(child)]);

        this._withDisabledLayout(() => this._splitView.addView(child, Sizing.Distribute, index));
        this.layout(this._width, this._height);

        this._onDidChange = Event.any(...this._children.map((c) => c.onDidChange));
    }

    remove(instance: ITerminalInstance): void {
        let index: number | null = null;
        for (let i = 0; i < this._children.length; i++) {
            if (this._children[i].instance === instance) {
                index = i;
            }
        }
        if (index !== null) {
            this._children.splice(index, 1);
            this._terminalToPane.delete(instance);
            this._splitView.removeView(index, Sizing.Distribute);
            instance.detachFromElement();
        }
    }

    layout(width: number, height: number): void {
        this._width = width;
        this._height = height;
        if (this.orientation === Orientation.HORIZONTAL) {
            this._children.forEach((c) => c.orthogonalLayout(height));
            this._splitView.layout(width);
        } else {
            this._children.forEach((c) => c.orthogonalLayout(width));
            this._splitView.layout(height);
        }
    }

    setOrientation(orientation: Orientation): void {
        if (this.orientation === orientation) {
            return;
        }
        this.orientation = orientation;

        // Remove old split view
        while (this._container.children.length > 0) {
            this._container.children[0].remove();
        }

        // Create new split view with updated orientation
        this._createSplitView();
        this._withDisabledLayout(() => {
            this._children.forEach((child) => {
                child.orientation = orientation;
                this._splitView.addView(child, 1);
            });
        });
    }

    private _withDisabledLayout(innerFunction: () => void): void {
        // Whenever manipulating views that are going to be changed immediately, disabling
        // layout/resize events in the terminal prevent bad dimensions going to the pty.
        this._children.forEach((c) => (c.instance.disableLayout = true));
        innerFunction();
        this._children.forEach((c) => (c.instance.disableLayout = false));
    }
}

class SplitPane implements IView {
    minimumSize: number = splitPaneMinSize;
    maximumSize: number = Number.MAX_VALUE;

    orientation: Orientation | undefined;

    private _onDidChange: Event<number | undefined> = Event.None;
    get onDidChange(): Event<number | undefined> {
        return this._onDidChange;
    }

    readonly element: HTMLElement;

    constructor(
        readonly instance: ITerminalInstance,
        public orthogonalSize: number
    ) {
        this.element = document.createElement('div');
        this.element.className = 'terminal-split-pane';
        this.instance.attachToElement(this.element);
    }

    layout(size: number): void {
        // Only layout when both sizes are known
        if (!size || !this.orthogonalSize) {
            return;
        }

        if (this.orientation === Orientation.VERTICAL) {
            this.instance.layout({ width: this.orthogonalSize, height: size });
        } else {
            this.instance.layout({ width: size, height: this.orthogonalSize });
        }
    }

    orthogonalLayout(size: number): void {
        this.orthogonalSize = size;
    }
}
