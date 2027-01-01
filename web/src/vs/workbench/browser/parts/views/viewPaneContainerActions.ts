/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@/vs/base/common/async.js';
import { KeyChord, KeyCode, KeyMod } from '@/vs/base/common/keyCodes.js';
import * as nls from '@/vs/nls.js';
import { Action2, IAction2Options, registerAction2 } from '@/vs/platform/actions/common/actions.js';
import { IContextKeyService } from '@/vs/platform/contextkey/common/contextkey.js';
import { ServicesAccessor } from '@/vs/platform/instantiation/common/instantiation.js';
import { KeybindingWeight } from '@/vs/platform/keybinding/common/keybindingsRegistry.js';
import { FocusedViewContext } from '@/vs/workbench/common/contextkeys.js';
import { IViewDescriptorService, IViewPaneContainer, ViewVisibilityState } from '@/vs/workbench/common/views.js';
import { IViewsService } from '@/vs/workbench/services/views/common/viewsService.js';

export abstract class ViewPaneContainerAction<T extends IViewPaneContainer> extends Action2 {
    override readonly desc: Readonly<IAction2Options> & { viewPaneContainerId: string };
    constructor(desc: Readonly<IAction2Options> & { viewPaneContainerId: string }) {
        super(desc);
        this.desc = desc;
    }

    run(accessor: ServicesAccessor, ...args: unknown[]): unknown {
        const viewPaneContainer = accessor
            .get(IViewsService)
            .getActiveViewPaneContainerWithId(this.desc.viewPaneContainerId);
        if (viewPaneContainer) {
            return this.runInViewPaneContainer(accessor, <T>viewPaneContainer, ...args);
        }
        return undefined;
    }

    abstract runInViewPaneContainer(accessor: ServicesAccessor, viewPaneContainer: T, ...args: unknown[]): unknown;
}

class MoveViewPosition extends Action2 {
    constructor(
        desc: Readonly<IAction2Options>,
        private readonly offset: number
    ) {
        super(desc);
    }

    run(accessor: ServicesAccessor): Promise<void> {
        return asPromise(() => {
            const viewDescriptorService = accessor.get(IViewDescriptorService);
            const contextKeyService = accessor.get(IContextKeyService);

            const viewId = FocusedViewContext.getValue(contextKeyService);
            if (viewId === undefined) {
                return;
            }

            const viewContainer = viewDescriptorService.getViewContainerByViewId(viewId)!;
            const model = viewDescriptorService.getViewContainerModel(viewContainer);

            const viewDescriptor = model.visibleViewDescriptors.find((vd) => vd.id === viewId)!;
            const currentIndex = model.visibleViewDescriptors.indexOf(viewDescriptor);
            if (currentIndex + this.offset < 0 || currentIndex + this.offset >= model.visibleViewDescriptors.length) {
                return;
            }

            const newPosition = model.visibleViewDescriptors[currentIndex + this.offset];

            model.move(viewDescriptor.id, newPosition.id);
        });
    }
}

registerAction2(
    class MoveViewUp extends MoveViewPosition {
        constructor() {
            super(
                {
                    id: 'views.moveViewUp',
                    title: nls.localize('viewMoveUp', 'Move View Up'),
                    keybinding: {
                        primary: KeyChord(KeyMod.CtrlCmd + KeyCode.KeyK, KeyCode.UpArrow),
                        weight: KeybindingWeight.WorkbenchContrib + 1,
                        when: FocusedViewContext.notEqualsTo('')
                    }
                },
                -1
            );
        }
    }
);

registerAction2(
    class MoveViewLeft extends MoveViewPosition {
        constructor() {
            super(
                {
                    id: 'views.moveViewLeft',
                    title: nls.localize('viewMoveLeft', 'Move View Left'),
                    keybinding: {
                        primary: KeyChord(KeyMod.CtrlCmd + KeyCode.KeyK, KeyCode.LeftArrow),
                        weight: KeybindingWeight.WorkbenchContrib + 1,
                        when: FocusedViewContext.notEqualsTo('')
                    }
                },
                -1
            );
        }
    }
);

registerAction2(
    class MoveViewDown extends MoveViewPosition {
        constructor() {
            super(
                {
                    id: 'views.moveViewDown',
                    title: nls.localize('viewMoveDown', 'Move View Down'),
                    keybinding: {
                        primary: KeyChord(KeyMod.CtrlCmd + KeyCode.KeyK, KeyCode.DownArrow),
                        weight: KeybindingWeight.WorkbenchContrib + 1,
                        when: FocusedViewContext.notEqualsTo('')
                    }
                },
                1
            );
        }
    }
);

registerAction2(
    class MoveViewRight extends MoveViewPosition {
        constructor() {
            super(
                {
                    id: 'views.moveViewRight',
                    title: nls.localize('viewMoveRight', 'Move View Right'),
                    keybinding: {
                        primary: KeyChord(KeyMod.CtrlCmd + KeyCode.KeyK, KeyCode.RightArrow),
                        weight: KeybindingWeight.WorkbenchContrib + 1,
                        when: FocusedViewContext.notEqualsTo('')
                    }
                },
                1
            );
        }
    }
);

registerAction2(
    class MoveViews extends Action2 {
        constructor() {
            super({ id: 'vscode.moveViews', title: nls.localize('viewsMove', 'Move Views') });
        }

        async run(accessor: ServicesAccessor, options: { viewIds: string[]; destinationId: string }): Promise<void> {
            if (!Array.isArray(options?.viewIds) || typeof options?.destinationId !== 'string') {
                return Promise.reject(new Error('Invalid arguments'));
            }

            const viewDescriptorService = accessor.get(IViewDescriptorService);

            const destination = viewDescriptorService.getViewContainerById(options.destinationId);
            if (!destination) {
                return;
            }

            // FYI, don't use `moveViewsToContainer` in 1 shot, because it expects all views to have the same current location
            for (const viewId of options.viewIds) {
                const viewDescriptor = viewDescriptorService.getViewDescriptorById(viewId);
                if (viewDescriptor?.canMoveView) {
                    viewDescriptorService.moveViewsToContainer(
                        [viewDescriptor],
                        destination,
                        ViewVisibilityState.Default,
                        this.desc.id
                    );
                }
            }

            await accessor.get(IViewsService).openViewContainer(destination.id, true);
        }
    }
);
