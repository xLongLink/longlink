/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { Event } from '@vswork/core/common/event.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { TerminalExitReason, TerminalSettingId } from '@vswork/platform/terminal/common/terminal.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { MockContextKeyService } from '@vswork/platform/tests/keybinding/common/mockKeybindingService.js';
import { TestThemeService } from '@vswork/platform/tests/theme/common/testThemeService.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';

import { ITerminalInstance, ITerminalInstanceService } from '../../../../../../src/vs/workbench/contrib/terminal/browser/terminal.js';
import { TerminalEditorInput } from '../../../../../../src/vs/workbench/contrib/terminal/browser/terminalEditorInput.js';
import { ILifecycleService, ShutdownReason } from '../../../../../../src/vs/workbench/services/lifecycle/common/lifecycle.js';
import { TestLifecycleService } from '../../../common/workbenchTestServices.js';

suite('TerminalEditorInput', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    function createInput(shouldPersist: boolean, calls: string[]) {
        const instantiationService = disposables.add(new TestInstantiationService());
        const lifecycleService = disposables.add(new TestLifecycleService());
        instantiationService.stub(ILifecycleService, lifecycleService);
        instantiationService.stub(
            IConfigurationService,
            new TestConfigurationService({ [TerminalSettingId.EnablePersistentSessions]: true })
        );
        instantiationService.stub(IThemeService, new TestThemeService());
        instantiationService.stub(IContextKeyService, new MockContextKeyService());
        instantiationService.stub(IDialogService, new (class extends mock<IDialogService>() {})());
        instantiationService.stub(ITerminalInstanceService, new (class extends mock<ITerminalInstanceService>() {})());
        const instance = new (class extends mock<ITerminalInstance>() {
            override readonly shouldPersist = shouldPersist;
            override readonly onExit = Event.None;
            override readonly onDisposed = Event.None;
            override readonly onTitleChanged = Event.None;
            override readonly onIconChanged = Event.None;
            override readonly onDidFocus = Event.None;
            override readonly onDidBlur = Event.None;
            override readonly statusList = new (class extends mock<ITerminalInstance['statusList']>() {
                override readonly onDidChangePrimaryStatus = Event.None;
            })();
            override dispose(reason?: TerminalExitReason) {
                calls.push(`dispose:${reason}`);
            }
            override detachProcessAndDispose(reason: TerminalExitReason) {
                return asPromise(() => {
                    calls.push(`detach:${reason}`);
                });
            }
        })();
        const input = disposables.add(
            instantiationService.createInstance(TerminalEditorInput, URI.parse('vscode-terminal:/1/1'), instance)
        );
        return { input, lifecycleService };
    }

    test('on reload, keeps the process of a terminal that persists to reattach to, and ends one that does not persist, such as of an agent host terminal, as the panel does', () => {
        const persisting: string[] = [];
        const notPersisting: string[] = [];
        createInput(true, persisting).lifecycleService.fireShutdown(ShutdownReason.RELOAD);
        createInput(false, notPersisting).lifecycleService.fireShutdown(ShutdownReason.RELOAD);

        assert.deepStrictEqual(
            { persisting, notPersisting },
            {
                persisting: [`detach:${TerminalExitReason.Shutdown}`],
                notPersisting: [`dispose:${TerminalExitReason.Shutdown}`]
            }
        );
    });
});
