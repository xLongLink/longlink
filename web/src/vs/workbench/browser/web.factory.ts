/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asArray } from '@vswork/core/common/arrays.js';
import { DeferredPromise } from '@vswork/core/common/async.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { IDisposable, toDisposable } from '@vswork/core/common/lifecycle.js';
import { mark, PerformanceMark } from '@vswork/core/common/performance.js';
import { URI, UriComponents } from '@vswork/core/common/uri.js';
import { MenuId, MenuRegistry } from '@vswork/platform/actions/common/actions.js';
import { CommandsRegistry } from '@vswork/platform/commands/common/commands.js';
import { LogLevel } from '@vswork/platform/log/common/log.js';
import {
    IProgress,
    IProgressCompositeOptions,
    IProgressDialogOptions,
    IProgressNotificationOptions,
    IProgressOptions,
    IProgressStep,
    IProgressWindowOptions
} from '@vswork/platform/progress/common/progress.js';

import { IEmbedderTerminalOptions } from '@/vs/workbench/services/terminal/common/embedderTerminalService.js';
import { ICommand, ITunnel, ITunnelOptions, IWorkbench, IWorkbenchConstructionOptions, Menu } from '@/vs/workbench/browser/web.api.js';
import { BrowserMain } from '@/vs/workbench/browser/web.main.js';

let created = false;
const workbenchPromise = new DeferredPromise<IWorkbench>();

/**
 * Creates the workbench with the provided options in the provided container.
 *
 * @param domElement the container to create the workbench in
 * @param options for setting up the workbench
 */
export function create(domElement: HTMLElement, options: IWorkbenchConstructionOptions): IDisposable {
    // Mark start of workbench
    mark('code/didLoadWorkbenchMain');

    // Assert that the workbench is not created more than once. We currently
    // do not support this and require a full context switch to clean-up.
    if (created) {
        throw new Error('Unable to create the VSCode workbench more than once.');
    } else {
        created = true;
    }

    // Register commands if any
    if (Array.isArray(options.commands)) {
        const commands: readonly ICommand[] = options.commands;
        for (const command of commands) {
            CommandsRegistry.registerCommand(command.id, (accessor, ...args) => {
                // we currently only pass on the arguments but not the accessor
                // to the command to reduce our exposure of internal API.
                return command.handler(...args);
            });

            // Commands with labels appear in the command palette
            if (command.label) {
                for (const menu of asArray(command.menu ?? Menu.CommandPalette)) {
                    MenuRegistry.appendMenuItem(asMenuId(menu), { command: { id: command.id, title: command.label } });
                }
            }
        }
    }

    // Startup workbench and resolve waiters
    let instantiatedWorkbench: IWorkbench | undefined = undefined;
    new BrowserMain(domElement, options)
        .open()
        .then((workbench) => {
            instantiatedWorkbench = workbench;
            void workbenchPromise.complete(workbench);
        })
        .catch(onUnexpectedError);

    return toDisposable(() => {
        if (instantiatedWorkbench) {
            instantiatedWorkbench.shutdown()?.catch(onUnexpectedError);
        } else {
            workbenchPromise.p
                .then((instantiatedWorkbench) => instantiatedWorkbench.shutdown())
                .catch(onUnexpectedError);
        }
    });
}

function asMenuId(menu: Menu): MenuId {
    switch (menu) {
        case Menu.CommandPalette:
            return MenuId.CommandPalette;
        case Menu.StatusBarWindowIndicatorMenu:
            return MenuId.StatusBarWindowIndicatorMenu;
    }
}

export const commands = {
    /**
     * {@linkcode IWorkbench.commands IWorkbench.commands.executeCommand}
     */
    async executeCommand(command: string, ...args: unknown[]): Promise<unknown> {
        const workbench = await workbenchPromise.p;

        return workbench.commands.executeCommand(command, ...args);
    }
};

export const logger = {
    /**
     * {@linkcode IWorkbench.logger IWorkbench.logger.log}
     */
    log(level: LogLevel, message: string) {
        workbenchPromise.p.then((workbench) => workbench.logger.log(level, message)).catch(onUnexpectedError);
    }
};

export const env = {
    /**
     * {@linkcode IWorkbench.env IWorkbench.env.retrievePerformanceMarks}
     */
    async retrievePerformanceMarks(): Promise<[string, readonly PerformanceMark[]][]> {
        const workbench = await workbenchPromise.p;

        return workbench.env.retrievePerformanceMarks();
    },

    /**
     * {@linkcode IWorkbench.env IWorkbench.env.getUriScheme}
     */
    async getUriScheme(): Promise<string> {
        const workbench = await workbenchPromise.p;

        return workbench.env.getUriScheme();
    },

    /**
     * {@linkcode IWorkbench.env IWorkbench.env.openUri}
     */
    async openUri(target: URI | UriComponents): Promise<boolean> {
        const workbench = await workbenchPromise.p;

        return workbench.env.openUri(URI.isUri(target) ? target : URI.from(target));
    }
};

export const window = {
    /**
     * {@linkcode IWorkbench.window IWorkbench.window.withProgress}
     */
    async withProgress<R>(
        options:
            | IProgressOptions
            | IProgressDialogOptions
            | IProgressNotificationOptions
            | IProgressWindowOptions
            | IProgressCompositeOptions,
        task: (progress: IProgress<IProgressStep>) => Promise<R>
    ): Promise<R> {
        const workbench = await workbenchPromise.p;

        return workbench.window.withProgress(options, task);
    },

    async createTerminal(options: IEmbedderTerminalOptions): Promise<void> {
        const workbench = await workbenchPromise.p;
        workbench.window.createTerminal(options)?.catch(onUnexpectedError);
    },

    async showInformationMessage<T extends string>(message: string, ...items: T[]): Promise<T | undefined> {
        const workbench = await workbenchPromise.p;
        return await workbench.window.showInformationMessage(message, ...items);
    }
};

export const workspace = {
    /**
     * {@linkcode IWorkbench.workspace IWorkbench.workspace.didResolveRemoteAuthority}
     */
    async didResolveRemoteAuthority() {
        const workbench = await workbenchPromise.p;
        await workbench.workspace.didResolveRemoteAuthority();
    },

    /**
     * {@linkcode IWorkbench.workspace IWorkbench.workspace.openTunnel}
     */
    async openTunnel(tunnelOptions: ITunnelOptions): Promise<ITunnel> {
        const workbench = await workbenchPromise.p;

        return workbench.workspace.openTunnel(tunnelOptions);
    }
};
