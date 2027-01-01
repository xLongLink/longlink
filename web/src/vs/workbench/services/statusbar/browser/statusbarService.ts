/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $ } from '@/vs/base/browser/dom.js';
import { Emitter, Event } from '@/vs/base/common/event.js';
import { Disposable, DisposableStore, IDisposable, toDisposable } from '@/vs/base/common/lifecycle.js';
import { InstantiationType, registerSingleton } from '@/vs/platform/instantiation/common/extensions.js';
import { IInstantiationService } from '@/vs/platform/instantiation/common/instantiation.js';
import { IStorageService } from '@/vs/platform/storage/common/storage.js';
import { IThemeService } from '@/vs/platform/theme/common/themeService.js';
import { IStatusbarEntry, IStatusbarEntryAccessor, IStatusbarEntryLocation, IStatusbarEntryPriority, IStatusbarService, IStatusbarStyleOverride, StatusbarAlignment } from '@/vs/workbench/services/statusbar/browser/statusbar.js';
import { MultiWindowParts } from '@/ui/workbench/part.js';
import { AuxiliaryStatusbarPart, IAuxiliaryStatusbarPart, IStatusbarEntryContainer, MainStatusbarPart, StatusbarPart } from '@/ui/workbench/parts/statusbar/statusbarPart.js';

export class StatusbarService extends MultiWindowParts<StatusbarPart> implements IStatusbarService {
    declare readonly _serviceBrand: undefined;

    readonly mainPart: MainStatusbarPart;

    private readonly _onDidCreateAuxiliaryStatusbarPart = this._register(new Emitter<AuxiliaryStatusbarPart>());
    private readonly onDidCreateAuxiliaryStatusbarPart = this._onDidCreateAuxiliaryStatusbarPart.event;

    constructor(
        @IInstantiationService
        private readonly instantiationService: IInstantiationService,
        @IStorageService storageService: IStorageService,
        @IThemeService themeService: IThemeService
    ) {
        super('workbench.statusBarService', themeService, storageService);

        this.mainPart = this._register(this.instantiationService.createInstance(MainStatusbarPart));
        this._register(this.registerPart(this.mainPart));

        this.onDidChangeEntryVisibility = this.mainPart.onDidChangeEntryVisibility;
    }

    //#region Auxiliary Statusbar Parts

    createAuxiliaryStatusbarPart(
        container: HTMLElement,
        instantiationService: IInstantiationService
    ): IAuxiliaryStatusbarPart {
        // Container
        const statusbarPartContainer = $('footer.part.statusbar', {
            role: 'status',
            'aria-live': 'off',
            tabIndex: '0'
        });
        statusbarPartContainer.style.position = 'relative';
        container.appendChild(statusbarPartContainer);

        // Statusbar Part
        const statusbarPart = instantiationService.createInstance(AuxiliaryStatusbarPart, statusbarPartContainer);
        const disposable = this.registerPart(statusbarPart);

        statusbarPart.create(statusbarPartContainer);

        Event.once(statusbarPart.onWillDispose)(() => disposable.dispose());

        // Emit internal event
        this._onDidCreateAuxiliaryStatusbarPart.fire(statusbarPart);

        return statusbarPart;
    }

    createScoped(statusbarEntryContainer: IStatusbarEntryContainer, disposables: DisposableStore): IStatusbarService {
        return disposables.add(
            this.instantiationService.createInstance(ScopedStatusbarService, statusbarEntryContainer)
        );
    }

    //#endregion

    //#region Service Implementation

    readonly onDidChangeEntryVisibility: Event<{ id: string; visible: boolean }>;

    addEntry(
        entry: IStatusbarEntry,
        id: string,
        alignment: StatusbarAlignment,
        priorityOrLocation: number | IStatusbarEntryLocation | IStatusbarEntryPriority = 0
    ): IStatusbarEntryAccessor {
        if (entry.showInAllWindows) {
            return this.doAddEntryToAllWindows(entry, id, alignment, priorityOrLocation);
        }

        return this.mainPart.addEntry(entry, id, alignment, priorityOrLocation);
    }

    private doAddEntryToAllWindows(
        originalEntry: IStatusbarEntry,
        id: string,
        alignment: StatusbarAlignment,
        priorityOrLocation: number | IStatusbarEntryLocation | IStatusbarEntryPriority = 0
    ): IStatusbarEntryAccessor {
        const entryDisposables = new DisposableStore();

        const accessors = new Set<IStatusbarEntryAccessor>();

        let entry = originalEntry;
        function addEntry(part: StatusbarPart | AuxiliaryStatusbarPart): void {
            const partDisposables = new DisposableStore();
            partDisposables.add(part.onWillDispose(() => partDisposables.dispose()));

            const accessor = partDisposables.add(part.addEntry(entry, id, alignment, priorityOrLocation));
            accessors.add(accessor);
            partDisposables.add(toDisposable(() => accessors.delete(accessor)));

            entryDisposables.add(partDisposables);
            partDisposables.add(toDisposable(() => entryDisposables.delete(partDisposables)));
        }

        for (const part of this.parts) {
            addEntry(part);
        }

        entryDisposables.add(this.onDidCreateAuxiliaryStatusbarPart((part) => addEntry(part)));

        return {
            update: (updatedEntry: IStatusbarEntry) => {
                entry = updatedEntry;

                for (const update of accessors) {
                    update.update(updatedEntry);
                }
            },
            dispose: () => entryDisposables.dispose()
        };
    }

    isEntryVisible(id: string): boolean {
        return this.mainPart.isEntryVisible(id);
    }

    updateEntryVisibility(id: string, visible: boolean): void {
        for (const part of this.parts) {
            part.updateEntryVisibility(id, visible);
        }
    }

    overrideEntry(id: string, override: Partial<IStatusbarEntry>): IDisposable {
        const disposables = new DisposableStore();

        for (const part of this.parts) {
            disposables.add(part.overrideEntry(id, override));
        }

        return disposables;
    }

    focus(preserveEntryFocus?: boolean): void {
        this.activePart.focus(preserveEntryFocus);
    }

    focusNextEntry(): void {
        this.activePart.focusNextEntry();
    }

    focusPreviousEntry(): void {
        this.activePart.focusPreviousEntry();
    }

    isEntryFocused(): boolean {
        return this.activePart.isEntryFocused();
    }

    overrideStyle(style: IStatusbarStyleOverride): IDisposable {
        const disposables = new DisposableStore();

        for (const part of this.parts) {
            disposables.add(part.overrideStyle(style));
        }

        return disposables;
    }

    //#endregion
}

export class ScopedStatusbarService extends Disposable implements IStatusbarService {
    declare readonly _serviceBrand: undefined;

    constructor(
        private readonly statusbarEntryContainer: IStatusbarEntryContainer,
        @IStatusbarService private readonly statusbarService: IStatusbarService
    ) {
        super();

        this.onDidChangeEntryVisibility = this.statusbarEntryContainer.onDidChangeEntryVisibility;
    }

    createAuxiliaryStatusbarPart(
        container: HTMLElement,
        instantiationService: IInstantiationService
    ): IAuxiliaryStatusbarPart {
        return this.statusbarService.createAuxiliaryStatusbarPart(container, instantiationService);
    }

    createScoped(statusbarEntryContainer: IStatusbarEntryContainer, disposables: DisposableStore): IStatusbarService {
        return this.statusbarService.createScoped(statusbarEntryContainer, disposables);
    }

    getPart(): IStatusbarEntryContainer {
        return this.statusbarEntryContainer;
    }

    readonly onDidChangeEntryVisibility: Event<{ id: string; visible: boolean }>;

    addEntry(
        entry: IStatusbarEntry,
        id: string,
        alignment: StatusbarAlignment,
        priorityOrLocation: number | IStatusbarEntryLocation | IStatusbarEntryPriority = 0
    ): IStatusbarEntryAccessor {
        return this.statusbarEntryContainer.addEntry(entry, id, alignment, priorityOrLocation);
    }

    isEntryVisible(id: string): boolean {
        return this.statusbarEntryContainer.isEntryVisible(id);
    }

    updateEntryVisibility(id: string, visible: boolean): void {
        this.statusbarEntryContainer.updateEntryVisibility(id, visible);
    }

    overrideEntry(id: string, override: Partial<IStatusbarEntry>): IDisposable {
        return this.statusbarEntryContainer.overrideEntry(id, override);
    }

    focus(preserveEntryFocus?: boolean): void {
        this.statusbarEntryContainer.focus(preserveEntryFocus);
    }

    focusNextEntry(): void {
        this.statusbarEntryContainer.focusNextEntry();
    }

    focusPreviousEntry(): void {
        this.statusbarEntryContainer.focusPreviousEntry();
    }

    isEntryFocused(): boolean {
        return this.statusbarEntryContainer.isEntryFocused();
    }

    overrideStyle(style: IStatusbarStyleOverride): IDisposable {
        return this.statusbarEntryContainer.overrideStyle(style);
    }
}

registerSingleton(IStatusbarService, StatusbarService, InstantiationType.Eager);
