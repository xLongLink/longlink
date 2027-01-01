/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';

import { IConfigurationService } from '@/vs/platform/configuration/common/configuration.js';
import { ILogService, NullLogService } from '@/vs/platform/log/common/log.js';
import {
    AbstractCommandsQuickAccessProvider,
    ICommandQuickPick
} from '@/vs/platform/quickinput/browser/commandsQuickAccess.js';
import { InMemoryStorageService, IStorageService } from '@/vs/platform/storage/common/storage.js';
import { NullTelemetryService } from '@/vs/platform/telemetry/common/telemetryUtils.js';
import { NullCommandService } from '@web/editor/tests/platform/commands/common/nullCommandService.js';
import { TestConfigurationService } from '@web/editor/tests/platform/configuration/common/testConfigurationService.js';
import { TestDialogService } from '@web/editor/tests/platform/dialogs/common/testDialogService.js';
import { TestInstantiationService } from '@web/editor/tests/platform/instantiation/common/instantiationServiceMock.js';
import { MockKeybindingService } from '@web/editor/tests/platform/keybinding/common/mockKeybindingService.js';

class TestCommandsQuickAccessProvider extends AbstractCommandsQuickAccessProvider {
    commandPicks: ICommandQuickPick[] = [];

    protected getCommandPicks(): Promise<ICommandQuickPick[]> {
        return asPromise(() => {
            return this.commandPicks;
        });
    }

    protected hasAdditionalCommandPicks(): boolean {
        return false;
    }

    protected getAdditionalCommandPicks(): Promise<ICommandQuickPick[]> {
        return Promise.resolve([]);
    }

    async getPicks(filter: string): Promise<string[]> {
        const disposables = new DisposableStore();
        const picks = await this._getPicks(filter, disposables, CancellationToken.None);
        disposables.dispose();
        assert.ok(!('picks' in picks) && !('items' in picks));
        return picks.map((pick) => (pick.type === 'separator' ? `--- ${pick.label}` : pick.commandId));
    }
}

function commandPick(commandId: string, label: string, description?: string): ICommandQuickPick {
    return {
        commandId,
        label,
        commandDescription: description ? { value: description, original: description } : undefined
    };
}

suite('CommandsQuickAccess', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    function createProvider(): TestCommandsQuickAccessProvider {
        const instantiationService = disposables.add(new TestInstantiationService());
        instantiationService.stub(IStorageService, disposables.add(new InMemoryStorageService()));
        instantiationService.stub(IConfigurationService, new TestConfigurationService());
        instantiationService.stub(ILogService, new NullLogService());
        return disposables.add(
            new TestCommandsQuickAccessProvider(
                { showAlias: false },
                instantiationService,
                new MockKeybindingService(),
                NullCommandService,
                NullTelemetryService,
                new TestDialogService()
            )
        );
    }

    test('similar commands reflect added, removed and changed commands', async () => {
        const provider = createProvider();

        provider.commandPicks = [
            commandPick('format', 'Format Document', 'Beautify the code'),
            commandPick('prettify', 'Prettify JSON', 'Beautify beautify JSON'),
            commandPick('wrap', 'Toggle Word Wrap')
        ];
        const first = await provider.getPicks('beautify');

        provider.commandPicks = [
            commandPick('format', 'Format Document', 'Indent the code'),
            commandPick('wrap', 'Toggle Word Wrap'),
            commandPick('tidy', 'Tidy Markup', 'Beautify markup')
        ];
        const second = await provider.getPicks('beautify');

        assert.deepStrictEqual(
            { first, second },
            { first: ['--- similar commands', 'prettify'], second: ['--- similar commands', 'tidy'] }
        );
    });

    test('similar commands with equal scores are limited in command order', async () => {
        const provider = createProvider();
        const createPicks = (ids: number[]) =>
            ids.map((id) => commandPick(`command${id}`, `Command ${id}`, 'Beautify'));

        provider.commandPicks = createPicks([1, 2, 3, 4, 5, 6]);
        const first = await provider.getPicks('beautify');

        provider.commandPicks = createPicks([6, 1, 2, 3, 4, 5]);
        const second = await provider.getPicks('beautify');

        assert.deepStrictEqual(
            { first, second },
            {
                first: ['--- similar commands', 'command1', 'command2', 'command3', 'command4', 'command5'],
                second: ['--- similar commands', 'command1', 'command2', 'command3', 'command4', 'command6']
            }
        );
    });
});
