/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '@/vs/base/common/event.js';
import { InstantiationType, registerSingleton } from '@/vs/platform/instantiation/common/extensions.js';
import { createDecorator } from '@/vs/platform/instantiation/common/instantiation.js';
import type { IShellLaunchConfig, ITerminalPty } from '@/vs/platform/terminal/common/terminal.js';

import type { IBrowserWorkbenchEnvironmentService } from '@/vs/workbench/services/environment/browser/environmentService.js';
import type { IWorkbenchEnvironmentService } from '@/vs/workbench/services/environment/common/environmentService.js';

export function workspaceTerminal(environment: IWorkbenchEnvironmentService) {
    return (environment as IBrowserWorkbenchEnvironmentService).options?.workspaceTerminal;
}

export const IEmbedderTerminalService = createDecorator<IEmbedderTerminalService>('embedderTerminalService');

/**
 * Manages terminals that the embedder can create before the terminal contrib is available.
 */
export interface IEmbedderTerminalService {
    readonly _serviceBrand: undefined;

    readonly onDidCreateTerminal: Event<IShellLaunchConfig>;

    createTerminal(options: IEmbedderTerminalOptions): void;
}

export interface IEmbedderTerminalOptions {
    name: string;
    createPty(): ITerminalPty;
}

class EmbedderTerminalService implements IEmbedderTerminalService {
    declare _serviceBrand: undefined;

    private readonly _onDidCreateTerminal = new Emitter<IShellLaunchConfig>();
    readonly onDidCreateTerminal = Event.buffer(this._onDidCreateTerminal.event, 'onDidCreateTerminal');

    createTerminal(options: IEmbedderTerminalOptions): void {
        this._onDidCreateTerminal.fire({
            name: options.name,
            isFeatureTerminal: true,
            customPtyImplementation: options.createPty
        });
    }
}

registerSingleton(IEmbedderTerminalService, EmbedderTerminalService, InstantiationType.Delayed);
