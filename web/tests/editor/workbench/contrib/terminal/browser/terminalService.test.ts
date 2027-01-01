/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { deepStrictEqual, fail, strictEqual } from 'assert';

import { onUnexpectedError } from '@/vs/base/common/errors.js';
import { Emitter } from '@/vs/base/common/event.js';
import { URI } from '@/vs/base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@web/tests/editor/core/common/utils.js';
import type { IConfigurationChangeEvent } from '@/vs/platform/configuration/common/configuration.js';
import { IContextKey } from '@/vs/platform/contextkey/common/contextkey.js';
import { IDialogService } from '@/vs/platform/dialogs/common/dialogs.js';
import {
    type IShellLaunchConfig,
    TerminalLocation,
} from '@/vs/platform/terminal/common/terminal.js';
import { TestConfigurationService } from '@web/tests/editor/platform/configuration/common/testConfigurationService.js';
import { TestDialogService } from '@web/tests/editor/platform/dialogs/common/testDialogService.js';

import {
    ITerminalInstance,
    ITerminalInstanceService,
    ITerminalService
} from '@/vs/workbench/contrib/terminal/browser/terminal.js';
import { TerminalService } from '@/vs/workbench/contrib/terminal/browser/terminalService.js';
import { TERMINAL_CONFIG_SECTION } from '@/vs/workbench/contrib/terminal/common/terminal.js';
import { workbenchInstantiationService } from '@web/tests/editor/workbench/browser/workbenchTestServices.js';

suite('Workbench - TerminalService', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    let terminalService: TerminalService;
    let configurationService: TestConfigurationService;
    let dialogService: TestDialogService;
    let instantiationService: ReturnType<typeof workbenchInstantiationService>;

    setup(() => {
        dialogService = new TestDialogService();
        configurationService = new TestConfigurationService({
            files: {},
            terminal: { integrated: { confirmOnKill: 'never', enablePersistentSessions: true } }
        });

        instantiationService = workbenchInstantiationService(
            { configurationService: () => configurationService },
            store
        );
        instantiationService.stub(IDialogService, dialogService);
        instantiationService.stub(ITerminalInstanceService, 'getBackend', undefined);
        instantiationService.stub(ITerminalInstanceService, 'getRegisteredBackends', []);

        terminalService = store.add(instantiationService.createInstance(TerminalService));
        instantiationService.stub(ITerminalService, terminalService);
    });

    suite('background terminals', () => {
        test('should remove disposed hidden terminals and their listeners', async () => {
            const disposalEmitters = Array.from({ length: 3 }, () => store.add(new Emitter<ITerminalInstance>()));
            const instances = disposalEmitters.map(
                (emitter, index) =>
                    ({
                        instanceId: index + 1,
                        onDisposed: emitter.event
                    }) satisfies Partial<ITerminalInstance> as unknown as ITerminalInstance
            );
            let instanceIndex = 0;
            instantiationService.stub(ITerminalInstanceService, 'convertProfileToShellLaunchConfig', () => ({
                hideFromUser: true
            }));
            instantiationService.stub(ITerminalInstanceService, 'createInstance', () => instances[instanceIndex++]);
            terminalService.registerProcessSupport(true);

            const backgroundedTerminalDisposables = Reflect.get(
                terminalService,
                '_backgroundedTerminalDisposables'
            ) as { size: number };
            for (let i = 0; i < instances.length; i++) {
                const instance = await terminalService.createTerminal({
                    config: { hideFromUser: true },
                    skipContributedProfileCheck: true
                });

                strictEqual(terminalService.instances.includes(instance), true);
                strictEqual(backgroundedTerminalDisposables.size, 1);
                strictEqual(disposalEmitters[i].hasListeners(), true);

                disposalEmitters[i].fire(instance);

                strictEqual(terminalService.instances.includes(instance), false);
                strictEqual(backgroundedTerminalDisposables.size, 0);
                strictEqual(disposalEmitters[i].hasListeners(), false);
            }
        });
    });

    test('applies the default cwd only to visible local terminals', async () => {
        const home = URI.file('/home/user');
        terminalService.setPanelDefaultCwd(Promise.resolve(home));
        const resolveCwd = Reflect.get(terminalService, '_resolveCwd') as (
            shellLaunchConfig: IShellLaunchConfig,
            split: boolean,
            options: { location?: TerminalLocation; cwd?: URI } | undefined,
            useDefaultCwd: boolean
        ) => Promise<void>;
        const panel = { location: TerminalLocation.Panel };
        const local: IShellLaunchConfig = {};
        const implicitPanel: IShellLaunchConfig = {};
        const editor: IShellLaunchConfig = {};
        const explicit: IShellLaunchConfig = {};
        const explicitCwd = URI.file('/explicit');
        const hidden: IShellLaunchConfig = { hideFromUser: true };
        const contributed: IShellLaunchConfig = {};
        const extension: IShellLaunchConfig = { extHostTerminalId: 'extension-terminal' };

        await resolveCwd.call(terminalService, local, false, panel, true);
        await resolveCwd.call(terminalService, implicitPanel, false, undefined, true);
        await resolveCwd.call(terminalService, editor, false, { location: TerminalLocation.Editor }, true);
        await resolveCwd.call(terminalService, explicit, false, { cwd: explicitCwd }, true);
        await resolveCwd.call(terminalService, hidden, false, panel, true);
        await resolveCwd.call(terminalService, contributed, false, panel, false);
        await resolveCwd.call(terminalService, extension, false, panel, true);

        deepStrictEqual(
            {
                local: local.cwd,
                implicitPanel: implicitPanel.cwd,
                editor: editor.cwd,
                explicit: explicit.cwd,
                hidden: hidden.cwd,
                contributed: contributed.cwd,
                extension: extension.cwd
            },
            {
                local: home,
                implicitPanel: home,
                editor: undefined,
                explicit: explicitCwd,
                hidden: undefined,
                contributed: undefined,
                extension: undefined
            }
        );
    });

    test('does not apply the panel default cwd without local process support', async () => {
        terminalService.setPanelDefaultCwd(Promise.resolve(URI.file('/home/user')));
        (Reflect.get(terminalService, '_processSupportContextKey') as IContextKey<boolean>).set(false);
        const resolveCwd = Reflect.get(terminalService, '_resolveCwd') as (
            shellLaunchConfig: IShellLaunchConfig,
            split: boolean,
            options: { location: TerminalLocation },
            useDefaultCwd: boolean
        ) => Promise<void>;
        const local: IShellLaunchConfig = {};

        await resolveCwd.call(terminalService, local, false, { location: TerminalLocation.Panel }, true);

        strictEqual(local.cwd, undefined);
    });

    suite('safeDisposeTerminal', () => {
        let onExitEmitter: Emitter<number | undefined>;

        setup(() => {
            onExitEmitter = store.add(new Emitter<number | undefined>());
        });

        test('should not show prompt when confirmOnKill is never', async () => {
            await setConfirmOnKill(configurationService, 'never');
            await terminalService.safeDisposeTerminal({
                target: TerminalLocation.Editor,
                hasChildProcesses: true,
                onExit: onExitEmitter.event,
                dispose: () => onExitEmitter.fire(undefined)
            } satisfies Partial<ITerminalInstance> as unknown as ITerminalInstance);
            await terminalService.safeDisposeTerminal({
                target: TerminalLocation.Panel,
                hasChildProcesses: true,
                onExit: onExitEmitter.event,
                dispose: () => onExitEmitter.fire(undefined)
            } satisfies Partial<ITerminalInstance> as unknown as ITerminalInstance);
        });
        test('should not show prompt when any terminal editor is closed (handled by editor itself)', async () => {
            await setConfirmOnKill(configurationService, 'editor');
            Promise.resolve(
                terminalService.safeDisposeTerminal({
                    target: TerminalLocation.Editor,
                    hasChildProcesses: true,
                    onExit: onExitEmitter.event,
                    dispose: () => onExitEmitter.fire(undefined)
                } satisfies Partial<ITerminalInstance> as unknown as ITerminalInstance)
            ).catch(onUnexpectedError);
            await setConfirmOnKill(configurationService, 'always');
            Promise.resolve(
                terminalService.safeDisposeTerminal({
                    target: TerminalLocation.Editor,
                    hasChildProcesses: true,
                    onExit: onExitEmitter.event,
                    dispose: () => onExitEmitter.fire(undefined)
                } satisfies Partial<ITerminalInstance> as unknown as ITerminalInstance)
            ).catch(onUnexpectedError);
        });
        test('should not show prompt when confirmOnKill is editor and panel terminal is closed', async () => {
            await setConfirmOnKill(configurationService, 'editor');
            Promise.resolve(
                terminalService.safeDisposeTerminal({
                    target: TerminalLocation.Panel,
                    hasChildProcesses: true,
                    onExit: onExitEmitter.event,
                    dispose: () => onExitEmitter.fire(undefined)
                } satisfies Partial<ITerminalInstance> as unknown as ITerminalInstance)
            ).catch(onUnexpectedError);
        });
        test('should show prompt when confirmOnKill is panel and panel terminal is closed', async () => {
            await setConfirmOnKill(configurationService, 'panel');
            // No child process cases
            dialogService.setConfirmResult({ confirmed: false });
            Promise.resolve(
                terminalService.safeDisposeTerminal({
                    target: TerminalLocation.Panel,
                    hasChildProcesses: false,
                    onExit: onExitEmitter.event,
                    dispose: () => onExitEmitter.fire(undefined)
                } satisfies Partial<ITerminalInstance> as unknown as ITerminalInstance)
            ).catch(onUnexpectedError);
            dialogService.setConfirmResult({ confirmed: true });
            Promise.resolve(
                terminalService.safeDisposeTerminal({
                    target: TerminalLocation.Panel,
                    hasChildProcesses: false,
                    onExit: onExitEmitter.event,
                    dispose: () => onExitEmitter.fire(undefined)
                } satisfies Partial<ITerminalInstance> as unknown as ITerminalInstance)
            ).catch(onUnexpectedError);
            // Child process cases
            dialogService.setConfirmResult({ confirmed: false });
            await terminalService.safeDisposeTerminal({
                target: TerminalLocation.Panel,
                hasChildProcesses: true,
                dispose: () => fail()
            } satisfies Partial<ITerminalInstance> as unknown as ITerminalInstance);
            dialogService.setConfirmResult({ confirmed: true });
            Promise.resolve(
                terminalService.safeDisposeTerminal({
                    target: TerminalLocation.Panel,
                    hasChildProcesses: true,
                    onExit: onExitEmitter.event,
                    dispose: () => onExitEmitter.fire(undefined)
                } satisfies Partial<ITerminalInstance> as unknown as ITerminalInstance)
            ).catch(onUnexpectedError);
        });
        test('should show prompt when confirmOnKill is always and panel terminal is closed', async () => {
            await setConfirmOnKill(configurationService, 'always');
            // No child process cases
            dialogService.setConfirmResult({ confirmed: false });
            Promise.resolve(
                terminalService.safeDisposeTerminal({
                    target: TerminalLocation.Panel,
                    hasChildProcesses: false,
                    onExit: onExitEmitter.event,
                    dispose: () => onExitEmitter.fire(undefined)
                } satisfies Partial<ITerminalInstance> as unknown as ITerminalInstance)
            ).catch(onUnexpectedError);
            dialogService.setConfirmResult({ confirmed: true });
            Promise.resolve(
                terminalService.safeDisposeTerminal({
                    target: TerminalLocation.Panel,
                    hasChildProcesses: false,
                    onExit: onExitEmitter.event,
                    dispose: () => onExitEmitter.fire(undefined)
                } satisfies Partial<ITerminalInstance> as unknown as ITerminalInstance)
            ).catch(onUnexpectedError);
            // Child process cases
            dialogService.setConfirmResult({ confirmed: false });
            await terminalService.safeDisposeTerminal({
                target: TerminalLocation.Panel,
                hasChildProcesses: true,
                dispose: () => fail()
            } satisfies Partial<ITerminalInstance> as unknown as ITerminalInstance);
            dialogService.setConfirmResult({ confirmed: true });
            Promise.resolve(
                terminalService.safeDisposeTerminal({
                    target: TerminalLocation.Panel,
                    hasChildProcesses: true,
                    onExit: onExitEmitter.event,
                    dispose: () => onExitEmitter.fire(undefined)
                } satisfies Partial<ITerminalInstance> as unknown as ITerminalInstance)
            ).catch(onUnexpectedError);
        });
    });
});

async function setConfirmOnKill(
    configurationService: TestConfigurationService,
    value: 'never' | 'always' | 'panel' | 'editor'
) {
    await configurationService.setUserConfiguration(TERMINAL_CONFIG_SECTION, { confirmOnKill: value });
    configurationService.onDidChangeConfigurationEmitter.fire({
        affectsConfiguration: () => true,
        affectedKeys: ['terminal.integrated.confirmOnKill']
    } as unknown as IConfigurationChangeEvent);
}
