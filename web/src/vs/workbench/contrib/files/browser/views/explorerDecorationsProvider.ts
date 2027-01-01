/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@vswork/core/common/async.js';
import { toErrorMessage } from '@vswork/core/common/errorMessage.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize } from '@vswork/core/nls.js';
import { listDeemphasizedForeground, listInvalidItemForeground } from '@vswork/platform/theme/common/colorRegistry.js';
import { IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';

import { IDecorationData, IDecorationsProvider } from '@/vs/workbench/services/decorations/common/decorations.js';
import { ExplorerItem } from '@/vs/workbench/contrib/files/common/explorerModel.js';
import { IExplorerService } from '@/vs/workbench/contrib/files/browser/files.js';
import { explorerRootErrorEmitter } from '@/vs/workbench/contrib/files/browser/views/explorerViewer.js';

export function provideDecorations(fileStat: ExplorerItem): IDecorationData | undefined {
    if (fileStat.isRoot && fileStat.error) {
        return {
            tooltip: localize(
                'canNotResolve',
                'Unable to resolve workspace folder ({0})',
                toErrorMessage(fileStat.error)
            ),
            letter: '!',
            color: listInvalidItemForeground
        };
    }
    if (fileStat.isSymbolicLink) {
        return { tooltip: localize('symbolicLlink', 'Symbolic Link'), letter: '\u2937' };
    }
    if (fileStat.isUnknown) {
        return { tooltip: localize('unknown', 'Unknown File Type'), letter: '?' };
    }
    if (fileStat.isExcluded) {
        return { color: listDeemphasizedForeground };
    }

    return undefined;
}

/**
 * Provides the explorer specific file decorations (symbolic link, unknown file
 * type, excluded, unresolvable root). The decorations are computed from the
 * explorer model and therefore apply to the whole window: register this provider
 * only once per window, otherwise every registration contributes its own badge
 * and decorations render multiple times.
 */
export class ExplorerDecorationsProvider implements IDecorationsProvider {
    readonly label: string = localize('label', 'Explorer');
    private readonly _onDidChange = new Emitter<URI[]>();
    private readonly toDispose = new DisposableStore();

    constructor(
        private readonly explorerService: IExplorerService,
        @IWorkspaceContextService contextService: IWorkspaceContextService
    ) {
        this.toDispose.add(this._onDidChange);
        this.toDispose.add(
            contextService.onDidChangeWorkspaceFolders((e) => {
                this._onDidChange.fire(e.changed.concat(e.added).map((wf) => wf.uri));
            })
        );
        this.toDispose.add(
            explorerRootErrorEmitter.event((resource) => {
                this._onDidChange.fire([resource]);
            })
        );
    }

    get onDidChange(): Event<URI[]> {
        return this._onDidChange.event;
    }

    provideDecorations(resource: URI): Promise<IDecorationData | undefined> {
        return asPromise(() => {
            const fileStat = this.explorerService.findClosest(resource);
            if (!fileStat) {
                throw new Error('ExplorerItem not found');
            }
            return provideDecorations(fileStat);
        });
    }

    dispose(): void {
        this.toDispose.dispose();
    }
}
