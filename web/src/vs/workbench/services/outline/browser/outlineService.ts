/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { IDisposable, toDisposable } from '@vswork/core/common/lifecycle.js';
import { LinkedList } from '@vswork/core/common/linkedList.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';

import { IEditorPane } from '@/vs/workbench/common/editor.js';
import { IOutline, IOutlineCreator, IOutlineService, OutlineTarget } from '@/vs/workbench/services/outline/browser/outline.js';

class OutlineService implements IOutlineService {
    declare _serviceBrand: undefined;

    private readonly _factories = new LinkedList<IOutlineCreator<IEditorPane, unknown>>();

    private readonly _onDidChange = new Emitter<void>();
    readonly onDidChange: Event<void> = this._onDidChange.event;

    notifyOutlineChanged(): void {
        this._onDidChange.fire();
    }

    canCreateOutline(pane: IEditorPane): boolean {
        for (const factory of this._factories) {
            if (factory.matches(pane)) {
                return true;
            }
        }
        return false;
    }

    async createOutline(
        pane: IEditorPane,
        target: OutlineTarget,
        token: CancellationToken
    ): Promise<IOutline<unknown> | undefined> {
        for (const factory of this._factories) {
            if (factory.matches(pane)) {
                return await factory.createOutline(pane, target, token);
            }
        }
        return undefined;
    }

    registerOutlineCreator(creator: IOutlineCreator<IEditorPane, unknown>): IDisposable {
        const rm = this._factories.push(creator);
        this._onDidChange.fire();
        return toDisposable(() => {
            rm();
            this._onDidChange.fire();
        });
    }
}

registerSingleton(IOutlineService, OutlineService, InstantiationType.Delayed);
