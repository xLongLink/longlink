/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { SplitPaneContainer } from '@/ui/features/terminal/splitPaneContainer.js';
import { getWindow } from '@/vs/base/browser/dom.js';
import { Orientation } from '@/ui/base/splitview/splitview.js';
import { asArray } from '@/vs/base/common/arrays.js';
import { Emitter } from '@/vs/base/common/event.js';
import { Disposable, dispose, IDisposable, toDisposable } from '@/vs/base/common/lifecycle.js';
import { hasKey, isNumber, type SingleOrMany } from '@/vs/base/common/types.js';
import { IInstantiationService } from '@/vs/platform/instantiation/common/instantiation.js';
import {
    IShellLaunchConfig,
    ITerminalTabLayoutInfoById,
    TerminalLocation
} from '@/vs/platform/terminal/common/terminal.js';

import { IViewDescriptorService, ViewContainerLocation } from '@/vs/workbench/common/views.js';
import { isHorizontal, IWorkbenchLayoutService, Position } from '@/vs/workbench/services/layout/browser/layoutService.js';
import { IPaneCompositePartService } from '@/vs/workbench/services/panecomposite/browser/panecomposite.js';
import { TERMINAL_VIEW_ID } from '@/vs/workbench/contrib/terminal/common/terminal.js';
import {
    Direction,
    ITerminalConfigurationService,
    ITerminalGroup,
    ITerminalInstance,
    ITerminalInstanceService
} from '@/vs/workbench/contrib/terminal/browser/terminal.js';
import { TerminalStatus } from '@/vs/workbench/contrib/terminal/browser/terminalStatusList.js';

const Constants = {
    /**
     * The number of cells the terminal gets added or removed when asked to increase or decrease
     * the view size.
     */
    ResizePartCellCount: 4
} as const;

export class TerminalGroup extends Disposable implements ITerminalGroup {
    private _terminalInstances: ITerminalInstance[] = [];
    private _splitPaneContainer: SplitPaneContainer | undefined;
    private _groupElement: HTMLElement | undefined;
    private _panelPosition: Position = Position.BOTTOM;
    private _terminalLocation: ViewContainerLocation = ViewContainerLocation.Panel;
    private _instanceDisposables: Map<number, IDisposable[]> = new Map();

    private _activeInstanceIndex: number = -1;

    get terminalInstances(): ITerminalInstance[] {
        return this._terminalInstances;
    }

    private _hadFocusOnExit: boolean = false;
    get hadFocusOnExit(): boolean {
        return this._hadFocusOnExit;
    }

    private _initialRelativeSizes: number[] | undefined;
    private _visible: boolean = false;

    private readonly _onDidDisposeInstance: Emitter<ITerminalInstance> = this._register(
        new Emitter<ITerminalInstance>()
    );
    readonly onDidDisposeInstance = this._onDidDisposeInstance.event;
    private readonly _onDidFocusInstance: Emitter<ITerminalInstance> = this._register(new Emitter<ITerminalInstance>());
    readonly onDidFocusInstance = this._onDidFocusInstance.event;
    private readonly _onDidChangeInstanceCapability: Emitter<ITerminalInstance> = this._register(
        new Emitter<ITerminalInstance>()
    );
    readonly onDidChangeInstanceCapability = this._onDidChangeInstanceCapability.event;
    private readonly _onDisposed: Emitter<ITerminalGroup> = this._register(new Emitter<ITerminalGroup>());
    readonly onDisposed = this._onDisposed.event;
    private readonly _onInstancesChanged: Emitter<void> = this._register(new Emitter<void>());
    readonly onInstancesChanged = this._onInstancesChanged.event;
    private readonly _onDidChangeActiveInstance = this._register(new Emitter<ITerminalInstance | undefined>());
    readonly onDidChangeActiveInstance = this._onDidChangeActiveInstance.event;
    private readonly _onPanelOrientationChanged = this._register(new Emitter<Orientation>());
    readonly onPanelOrientationChanged = this._onPanelOrientationChanged.event;

    constructor(
        private _container: HTMLElement | undefined,
        shellLaunchConfigOrInstance: IShellLaunchConfig | ITerminalInstance | undefined,
        @ITerminalConfigurationService
        private readonly _terminalConfigurationService: ITerminalConfigurationService,
        @ITerminalInstanceService
        private readonly _terminalInstanceService: ITerminalInstanceService,
        @IPaneCompositePartService
        private readonly _paneCompositePartService: IPaneCompositePartService,
        @IWorkbenchLayoutService
        private readonly _layoutService: IWorkbenchLayoutService,
        @IViewDescriptorService
        private readonly _viewDescriptorService: IViewDescriptorService,
        @IInstantiationService
        private readonly _instantiationService: IInstantiationService
    ) {
        super();
        if (shellLaunchConfigOrInstance) {
            this.addInstance(shellLaunchConfigOrInstance);
        }
        if (this._container) {
            this.attachToElement(this._container);
        }
        this._onPanelOrientationChanged.fire(
            this._terminalLocation === ViewContainerLocation.Panel && isHorizontal(this._panelPosition)
                ? Orientation.HORIZONTAL
                : Orientation.VERTICAL
        );
        this._register(
            toDisposable(() => {
                if (this._container && this._groupElement) {
                    this._groupElement.remove();
                    this._groupElement = undefined;
                }
            })
        );
    }

    addInstance(shellLaunchConfigOrInstance: IShellLaunchConfig | ITerminalInstance, parentTerminalId?: number): void {
        let instance: ITerminalInstance;
        // if a parent terminal is provided, find it
        // otherwise, parent is the active terminal
        const parentIndex = parentTerminalId
            ? this._terminalInstances.findIndex((t) => t.instanceId === parentTerminalId)
            : this._activeInstanceIndex;
        if (hasKey(shellLaunchConfigOrInstance, { instanceId: true })) {
            instance = shellLaunchConfigOrInstance;
        } else {
            instance = this._terminalInstanceService.createInstance(
                shellLaunchConfigOrInstance,
                TerminalLocation.Panel
            );
        }
        if (this._terminalInstances.length === 0) {
            this._terminalInstances.push(instance);
            this._activeInstanceIndex = 0;
        } else {
            this._terminalInstances.splice(parentIndex + 1, 0, instance);
        }
        this._initInstanceListeners(instance);

        if (this._splitPaneContainer) {
            this._splitPaneContainer.split(instance, parentIndex + 1);
        }

        this._onInstancesChanged.fire();
    }

    override dispose(): void {
        this._terminalInstances = [];
        this._onInstancesChanged.fire();
        this._splitPaneContainer?.dispose();
        super.dispose();
    }

    get activeInstance(): ITerminalInstance | undefined {
        if (this._terminalInstances.length === 0) {
            return undefined;
        }
        return this._terminalInstances[this._activeInstanceIndex];
    }

    getLayoutInfo(isActive: boolean): ITerminalTabLayoutInfoById {
        const instances = this.terminalInstances.filter(
            (instance) => isNumber(instance.persistentProcessId) && instance.shouldPersist
        );
        const totalSize = instances
            .map((t) => this._splitPaneContainer?.getPaneSize(t) || 0)
            .reduce((total, size) => total + size, 0);
        return {
            isActive: isActive,
            activePersistentProcessId: this.activeInstance ? this.activeInstance.persistentProcessId : undefined,
            terminals: instances.map((t) => {
                return {
                    relativeSize: totalSize > 0 ? this._splitPaneContainer!.getPaneSize(t) / totalSize : 0,
                    terminal: t.persistentProcessId || 0
                };
            })
        };
    }

    private _initInstanceListeners(instance: ITerminalInstance) {
        this._instanceDisposables.set(instance.instanceId, [
            instance.onDisposed((instance) => {
                this._onDidDisposeInstance.fire(instance);
                this._handleOnDidDisposeInstance(instance);
            }),
            instance.onDidFocus((instance) => {
                this._setActiveInstance(instance);
                this._onDidFocusInstance.fire(instance);
            }),
            instance.capabilities.onDidChangeCapabilities(() => this._onDidChangeInstanceCapability.fire(instance))
        ]);
    }

    private _handleOnDidDisposeInstance(instance: ITerminalInstance) {
        this._removeInstance(instance);
    }

    removeInstance(instance: ITerminalInstance) {
        this._removeInstance(instance);
    }

    private _removeInstance(instance: ITerminalInstance) {
        const index = this._terminalInstances.indexOf(instance);
        if (index === -1) {
            return;
        }

        const wasActiveInstance = instance === this.activeInstance;
        this._terminalInstances.splice(index, 1);

        // Adjust focus if the instance was active
        if (wasActiveInstance && this._terminalInstances.length > 0) {
            const newIndex = index < this._terminalInstances.length ? index : this._terminalInstances.length - 1;
            this.setActiveInstanceByIndex(newIndex);
            // TODO: Only focus the new instance if the group had focus?
            this.activeInstance?.focus(true);
        } else if (index < this._activeInstanceIndex) {
            // Adjust active instance index if needed
            this._activeInstanceIndex--;
        }

        this._splitPaneContainer?.remove(instance);

        // Fire events and dispose group if it was the last instance
        if (this._terminalInstances.length === 0) {
            this._hadFocusOnExit = instance.hadFocusOnExit;
            this._onDisposed.fire(this);
            this.dispose();
        } else {
            this._onInstancesChanged.fire();
        }

        // Dispose instance event listeners
        const disposables = this._instanceDisposables.get(instance.instanceId);
        if (disposables) {
            dispose(disposables);
            this._instanceDisposables.delete(instance.instanceId);
        }
    }

    moveInstance(instances: SingleOrMany<ITerminalInstance>, index: number, position: 'before' | 'after'): void {
        instances = asArray(instances);
        const hasInvalidInstance = instances.some((instance) => !this.terminalInstances.includes(instance));
        if (hasInvalidInstance) {
            return;
        }
        const insertIndex = position === 'before' ? index : index + 1;
        this._terminalInstances.splice(insertIndex, 0, ...instances);
        for (const item of instances) {
            const originSourceGroupIndex =
                position === 'after'
                    ? this._terminalInstances.indexOf(item)
                    : this._terminalInstances.lastIndexOf(item);
            this._terminalInstances.splice(originSourceGroupIndex, 1);
        }
        if (this._splitPaneContainer) {
            for (let i = 0; i < instances.length; i++) {
                const item = instances[i];
                this._splitPaneContainer.remove(item);
                this._splitPaneContainer.split(item, index + (position === 'before' ? i : 0));
            }
        }
        this._onInstancesChanged.fire();
    }

    private _setActiveInstance(instance: ITerminalInstance) {
        this.setActiveInstanceByIndex(this._getIndexFromId(instance.instanceId));
    }

    private _getIndexFromId(terminalId: number): number {
        let terminalIndex = -1;
        this.terminalInstances.forEach((terminalInstance, i) => {
            if (terminalInstance.instanceId === terminalId) {
                terminalIndex = i;
            }
        });
        if (terminalIndex === -1) {
            throw new Error(`Terminal with ID ${terminalId} does not exist (has it already been disposed?)`);
        }
        return terminalIndex;
    }

    setActiveInstanceByIndex(index: number, force?: boolean): void {
        // Check for invalid value
        if (index < 0 || index >= this._terminalInstances.length) {
            return;
        }

        const oldActiveInstance = this.activeInstance;
        this._activeInstanceIndex = index;
        if (oldActiveInstance !== this.activeInstance || force) {
            this._onInstancesChanged.fire();
            this._onDidChangeActiveInstance.fire(this.activeInstance);
        }
    }

    attachToElement(element: HTMLElement): void {
        this._container = element;

        // If we already have a group element, we can reparent it
        if (!this._groupElement) {
            this._groupElement = SplitPaneContainer.createElement();
        }

        this._container.appendChild(this._groupElement);
        if (!this._splitPaneContainer) {
            this._panelPosition = this._layoutService.getPanelPosition();
            this._terminalLocation = this._viewDescriptorService.getViewLocationById(TERMINAL_VIEW_ID)!;
            const orientation =
                this._terminalLocation === ViewContainerLocation.Panel && isHorizontal(this._panelPosition)
                    ? Orientation.HORIZONTAL
                    : Orientation.VERTICAL;
            this._splitPaneContainer = this._instantiationService.createInstance(
                SplitPaneContainer,
                this._groupElement,
                orientation
            );
            this.terminalInstances.forEach((instance) =>
                this._splitPaneContainer!.split(instance, this._activeInstanceIndex + 1)
            );
        }
    }

    get title(): string {
        if (this._terminalInstances.length === 0) {
            // Normally consumers should not call into title at all after the group is disposed but
            // this is required when the group is used as part of a tree.
            return '';
        }
        let title = this.terminalInstances[0].title + this._getBellTitle(this.terminalInstances[0]);
        if (this.terminalInstances[0].description) {
            title += ` (${this.terminalInstances[0].description})`;
        }
        for (let i = 1; i < this.terminalInstances.length; i++) {
            const instance = this.terminalInstances[i];
            if (instance.title) {
                title += `, ${instance.title + this._getBellTitle(instance)}`;
                if (instance.description) {
                    title += ` (${instance.description})`;
                }
            }
        }
        return title;
    }

    private _getBellTitle(instance: ITerminalInstance) {
        if (
            this._terminalConfigurationService.config.enableBell &&
            instance.statusList.statuses.some((e) => e.id === TerminalStatus.Bell)
        ) {
            return '*';
        }
        return '';
    }

    setVisible(visible: boolean): void {
        this._visible = visible;
        if (this._groupElement) {
            this._groupElement.style.display = visible ? '' : 'none';
        }
        this.terminalInstances.forEach((i) => i.setVisible(visible));
    }

    split(shellLaunchConfig: IShellLaunchConfig): ITerminalInstance {
        const instance = this._terminalInstanceService.createInstance(shellLaunchConfig, TerminalLocation.Panel);
        this.addInstance(instance, shellLaunchConfig.parentTerminalId);
        this._setActiveInstance(instance);
        return instance;
    }

    addDisposable(disposable: IDisposable): void {
        this._register(disposable);
    }

    layout(width: number, height: number): void {
        if (this._splitPaneContainer) {
            // Check if the panel position changed and rotate panes if so
            const newPanelPosition = this._layoutService.getPanelPosition();
            const newTerminalLocation = this._viewDescriptorService.getViewLocationById(TERMINAL_VIEW_ID)!;
            const terminalPositionChanged =
                newPanelPosition !== this._panelPosition || newTerminalLocation !== this._terminalLocation;
            if (terminalPositionChanged) {
                const newOrientation =
                    newTerminalLocation === ViewContainerLocation.Panel && isHorizontal(newPanelPosition)
                        ? Orientation.HORIZONTAL
                        : Orientation.VERTICAL;
                this._splitPaneContainer.setOrientation(newOrientation);
                this._panelPosition = newPanelPosition;
                this._terminalLocation = newTerminalLocation;
                this._onPanelOrientationChanged.fire(this._splitPaneContainer.orientation);
            }
            this._splitPaneContainer.layout(width, height);
            if (this._initialRelativeSizes && this._visible) {
                this.resizePanes(this._initialRelativeSizes);
                this._initialRelativeSizes = undefined;
            }
        }
    }

    focusPreviousPane(): void {
        const newIndex =
            this._activeInstanceIndex === 0 ? this._terminalInstances.length - 1 : this._activeInstanceIndex - 1;
        this.setActiveInstanceByIndex(newIndex);
    }

    focusNextPane(): void {
        const newIndex =
            this._activeInstanceIndex === this._terminalInstances.length - 1 ? 0 : this._activeInstanceIndex + 1;
        this.setActiveInstanceByIndex(newIndex);
    }

    private _getPosition(): Position {
        switch (this._terminalLocation) {
            case ViewContainerLocation.Panel:
                return this._panelPosition;
            case ViewContainerLocation.Sidebar:
                return this._layoutService.getSideBarPosition();
            case ViewContainerLocation.AuxiliaryBar:
                return this._layoutService.getSideBarPosition() === Position.LEFT ? Position.RIGHT : Position.LEFT;
            default:
                return this._panelPosition;
        }
    }

    private _getOrientation(): Orientation {
        return isHorizontal(this._getPosition()) ? Orientation.HORIZONTAL : Orientation.VERTICAL;
    }

    resizePane(direction: Direction): void {
        if (!this._splitPaneContainer) {
            return;
        }

        const isHorizontalResize = direction === Direction.Left || direction === Direction.Right;

        const groupOrientation = this._getOrientation();

        const shouldResizePart =
            (isHorizontalResize && groupOrientation === Orientation.VERTICAL) ||
            (!isHorizontalResize && groupOrientation === Orientation.HORIZONTAL);

        const font = this._terminalConfigurationService.getFont(getWindow(this._groupElement));
        // TODO: Support letter spacing and line height
        const charSize = isHorizontalResize ? font.charWidth : font.charHeight;

        if (charSize) {
            let resizeAmount = charSize * Constants.ResizePartCellCount;

            if (shouldResizePart) {
                const position = this._getPosition();
                const shouldShrink =
                    (position === Position.LEFT && direction === Direction.Left) ||
                    (position === Position.RIGHT && direction === Direction.Right) ||
                    (position === Position.BOTTOM && direction === Direction.Down) ||
                    (position === Position.TOP && direction === Direction.Up);

                if (shouldShrink) {
                    resizeAmount *= -1;
                }

                this._layoutService.resizePart(
                    this._paneCompositePartService.getPartId(this._terminalLocation),
                    resizeAmount,
                    resizeAmount
                );
            } else {
                this._splitPaneContainer.resizePane(this._activeInstanceIndex, direction, resizeAmount);
            }
        }
    }

    resizePanes(relativeSizes: number[]): void {
        if (!this._splitPaneContainer) {
            this._initialRelativeSizes = relativeSizes;
            return;
        }

        this._splitPaneContainer.resizePanes(relativeSizes);
    }
}
