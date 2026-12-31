/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { deepStrictEqual } from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { Emitter } from '@vswork/core/common/event.js';
import { isLinux, isWindows, OperatingSystem } from '@vswork/core/common/platform.js';
import type { SingleOrMany } from '@vswork/core/common/types.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import {
    ConfigurationTarget,
    type IConfigurationChangeEvent,
    IConfigurationService
} from '@vswork/platform/configuration/common/configuration.js';
import {
    IPickOptions,
    IQuickInputService,
    Omit,
    QuickPickInput
} from '@vswork/platform/quickinput/common/quickInput.js';
import { IRemoteAgentEnvironment } from '@vswork/platform/remote/common/remoteAgentEnvironment.js';
import {
    IExtensionTerminalProfile,
    ITerminalBackend,
    ITerminalProfile
} from '@vswork/platform/terminal/common/terminal.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { TestThemeService } from '@vswork/platform/tests/theme/common/testThemeService.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';

import { ITerminalInstanceService } from '../../../../../../src/vs/workbench/contrib/terminal/browser/terminal.js';
import {
    IProfileQuickPickItem,
    TerminalProfileQuickpick
} from '../../../../../../src/vs/workbench/contrib/terminal/browser/terminalProfileQuickpick.js';
import { TerminalProfileService } from '../../../../../../src/vs/workbench/contrib/terminal/browser/terminalProfileService.js';
import { ITerminalConfiguration, ITerminalProfileService } from '../../../../../../src/vs/workbench/contrib/terminal/common/terminal.js';
import { ITerminalContributionService } from '../../../../../../src/vs/workbench/contrib/terminal/common/terminalExtensionPoints.js';
import { IWorkbenchEnvironmentService } from '../../../../../../src/vs/workbench/services/environment/common/environmentService.js';
import { IExtensionService } from '../../../../../../src/vs/workbench/services/extensions/common/extensions.js';
import { IRemoteAgentService } from '../../../../../../src/vs/workbench/services/remote/common/remoteAgentService.js';
import { workbenchInstantiationService } from '../../../browser/workbenchTestServices.js';
import { TestExtensionService } from '../../../common/workbenchTestServices.js';

class TestTerminalProfileService extends TerminalProfileService implements Partial<ITerminalProfileService> {
    hasRefreshedProfiles: Promise<void> | undefined;
    override refreshAvailableProfiles(): void {
        this.hasRefreshedProfiles = this._refreshAvailableProfilesNow();
    }
    refreshAndAwaitAvailableProfiles(): Promise<void> {
        this.refreshAvailableProfiles();
        if (!this.hasRefreshedProfiles) {
            throw new Error('has not refreshed profiles yet');
        }
        return this.hasRefreshedProfiles;
    }
}

class MockTerminalProfileService implements Partial<ITerminalProfileService> {
    hasRefreshedProfiles: Promise<void> | undefined;
    _defaultProfileName: string | undefined;
    availableProfiles?: ITerminalProfile[] | undefined = [];
    contributedProfiles?: IExtensionTerminalProfile[] | undefined = [];
    getPlatformKey(): Promise<string> {
        return Promise.resolve('linux');
    }
    getDefaultProfileName(): string | undefined {
        return this._defaultProfileName;
    }
    setProfiles(profiles: ITerminalProfile[], contributed: IExtensionTerminalProfile[]): void {
        this.availableProfiles = profiles;
        this.contributedProfiles = contributed;
    }
    setDefaultProfileName(name: string): void {
        this._defaultProfileName = name;
    }
}

class MockQuickInputService implements Partial<IQuickInputService> {
    _pick: IProfileQuickPickItem = powershellPick;
    pick(
        picks: QuickPickInput<IProfileQuickPickItem>[] | Promise<QuickPickInput<IProfileQuickPickItem>[]>,
        options?: IPickOptions<IProfileQuickPickItem> & { canPickMany: true },
        token?: CancellationToken
    ): Promise<IProfileQuickPickItem[] | undefined>;
    pick(
        picks: QuickPickInput<IProfileQuickPickItem>[] | Promise<QuickPickInput<IProfileQuickPickItem>[]>,
        options?: IPickOptions<IProfileQuickPickItem> & { canPickMany: false },
        token?: CancellationToken
    ): Promise<IProfileQuickPickItem | undefined>;
    pick(
        picks: QuickPickInput<IProfileQuickPickItem>[] | Promise<QuickPickInput<IProfileQuickPickItem>[]>,
        options?: Omit<IPickOptions<IProfileQuickPickItem>, 'canPickMany'>,
        token?: CancellationToken
    ): Promise<IProfileQuickPickItem | undefined>;
    async pick(
        picks: QuickPickInput<IProfileQuickPickItem>[] | Promise<QuickPickInput<IProfileQuickPickItem>[]>
    ): Promise<SingleOrMany<IProfileQuickPickItem> | undefined> {
        await picks;
        return this._pick;
    }

    setPick(pick: IProfileQuickPickItem) {
        this._pick = pick;
    }
}

class TestTerminalProfileQuickpick extends TerminalProfileQuickpick {}

class TestTerminalExtensionService extends TestExtensionService {
    readonly _onDidChangeExtensions = new Emitter<void>();
}

class TestTerminalContributionService implements ITerminalContributionService {
    _serviceBrand: undefined;
    terminalProfiles: readonly IExtensionTerminalProfile[] = [];
    terminalCompletionProviders: readonly import('../../../../../../src/vs/workbench/contrib/terminal/common/terminalExtensionPoints.js').IExtensionTerminalCompletionProvider[] =
        [];
    private _onDidChangeTerminalCompletionProviders = new Emitter<void>();
    readonly onDidChangeTerminalCompletionProviders = this._onDidChangeTerminalCompletionProviders.event;
    setProfiles(profiles: IExtensionTerminalProfile[]): void {
        this.terminalProfiles = profiles;
    }
}

class TestTerminalInstanceService implements Partial<ITerminalInstanceService> {
    private readonly _backends = new Map<string, ITerminalBackend>();
    getRegisteredBackends() {
        return this._backends.values();
    }
    getBackend(remoteAuthority: string | undefined) {
        return Promise.resolve(this._backends.get(remoteAuthority ?? ''));
    }
    setProfiles(remoteAuthority: string | undefined, profiles: ITerminalProfile[]) {
        const backend = new (mock<ITerminalBackend>())();
        backend.getProfiles = () => Promise.resolve(profiles);
        this._backends.set(remoteAuthority ?? '', backend);
    }
}

class TestRemoteAgentService implements Partial<IRemoteAgentService> {
    private _os: OperatingSystem | undefined;
    setEnvironment(os: OperatingSystem) {
        this._os = os;
    }
    getEnvironment(): Promise<IRemoteAgentEnvironment | null> {
        return asPromise(() => {
            return { os: this._os } satisfies Partial<IRemoteAgentEnvironment> as unknown as IRemoteAgentEnvironment;
        });
    }
}

const defaultTerminalConfig: Partial<ITerminalConfiguration> = { profiles: { windows: {}, linux: {}, osx: {} } };
let powershellProfile = {
    profileName: 'PowerShell',
    path: 'C:\\Powershell.exe',
    isDefault: true,
    icon: Codicon.terminalPowershell
};
let jsdebugProfile = {
    extensionIdentifier: 'ms-vscode.js-debug-nightly',
    icon: 'debug',
    id: 'extension.js-debug.debugTerminal',
    title: 'JavaScript Debug Terminal'
};
const powershellPick = { label: 'Powershell', profile: powershellProfile, profileName: powershellProfile.profileName };
const jsdebugPick = { label: 'Javascript Debug Terminal', profile: jsdebugProfile, profileName: jsdebugProfile.title };

suite('TerminalProfileService', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    let configurationService: TestConfigurationService;
    let terminalInstanceService: TestTerminalInstanceService;
    let terminalProfileService: TestTerminalProfileService;
    let remoteAgentService: TestRemoteAgentService;
    let extensionService: TestTerminalExtensionService;
    let instantiationService: TestInstantiationService;

    setup(() => {
        configurationService = new TestConfigurationService({
            files: {},
            terminal: { integrated: defaultTerminalConfig }
        });
        instantiationService = workbenchInstantiationService(
            { configurationService: () => configurationService },
            store
        );
        remoteAgentService = new TestRemoteAgentService();
        terminalInstanceService = new TestTerminalInstanceService();
        extensionService = new TestTerminalExtensionService();

        const themeService = new TestThemeService();
        const terminalContributionService = new TestTerminalContributionService();

        instantiationService.stub(IExtensionService, extensionService);
        instantiationService.stub(IConfigurationService, configurationService);
        instantiationService.stub(IRemoteAgentService, remoteAgentService);
        instantiationService.stub(ITerminalContributionService, terminalContributionService);
        instantiationService.stub(ITerminalInstanceService, terminalInstanceService);
        instantiationService.stub(IWorkbenchEnvironmentService, { remoteAuthority: undefined });
        instantiationService.stub(IThemeService, themeService);

        //reset as these properties are changed in each test
        powershellProfile = {
            profileName: 'PowerShell',
            path: 'C:\\Powershell.exe',
            isDefault: true,
            icon: Codicon.terminalPowershell
        };
        jsdebugProfile = {
            extensionIdentifier: 'ms-vscode.js-debug-nightly',
            icon: 'debug',
            id: 'extension.js-debug.debugTerminal',
            title: 'JavaScript Debug Terminal'
        };

        terminalInstanceService.setProfiles(undefined, [powershellProfile]);
        terminalInstanceService.setProfiles('fakeremote', []);
        terminalContributionService.setProfiles([jsdebugProfile]);
        if (isWindows) {
            remoteAgentService.setEnvironment(OperatingSystem.Windows);
        } else if (isLinux) {
            remoteAgentService.setEnvironment(OperatingSystem.Linux);
        } else {
            remoteAgentService.setEnvironment(OperatingSystem.Macintosh);
        }
        terminalProfileService = store.add(instantiationService.createInstance(TestTerminalProfileService));
    });

    suite('Contributed Profiles', () => {
        test('should filter out contributed profiles set to null (Linux)', async () => {
            remoteAgentService.setEnvironment(OperatingSystem.Linux);
            await configurationService.setUserConfiguration('terminal', {
                integrated: { profiles: { linux: { 'JavaScript Debug Terminal': null } } }
            });
            configurationService.onDidChangeConfigurationEmitter.fire({
                affectsConfiguration: () => true,
                source: ConfigurationTarget.USER
            } satisfies Partial<IConfigurationChangeEvent> as unknown as IConfigurationChangeEvent);
            await terminalProfileService.refreshAndAwaitAvailableProfiles();
            deepStrictEqual(terminalProfileService.availableProfiles, [powershellProfile]);
            deepStrictEqual(terminalProfileService.contributedProfiles, []);
        });
        test('should filter out contributed profiles set to null (Windows)', async () => {
            remoteAgentService.setEnvironment(OperatingSystem.Windows);
            await configurationService.setUserConfiguration('terminal', {
                integrated: { profiles: { windows: { 'JavaScript Debug Terminal': null } } }
            });
            configurationService.onDidChangeConfigurationEmitter.fire({
                affectsConfiguration: () => true,
                source: ConfigurationTarget.USER
            } satisfies Partial<IConfigurationChangeEvent> as unknown as IConfigurationChangeEvent);
            await terminalProfileService.refreshAndAwaitAvailableProfiles();
            deepStrictEqual(terminalProfileService.availableProfiles, [powershellProfile]);
            deepStrictEqual(terminalProfileService.contributedProfiles, []);
        });
        test('should filter out contributed profiles set to null (macOS)', async () => {
            remoteAgentService.setEnvironment(OperatingSystem.Macintosh);
            await configurationService.setUserConfiguration('terminal', {
                integrated: { profiles: { osx: { 'JavaScript Debug Terminal': null } } }
            });
            configurationService.onDidChangeConfigurationEmitter.fire({
                affectsConfiguration: () => true,
                source: ConfigurationTarget.USER
            } satisfies Partial<IConfigurationChangeEvent> as unknown as IConfigurationChangeEvent);
            await terminalProfileService.refreshAndAwaitAvailableProfiles();
            deepStrictEqual(terminalProfileService.availableProfiles, [powershellProfile]);
            deepStrictEqual(terminalProfileService.contributedProfiles, []);
        });
        test('should include contributed profiles', async () => {
            await terminalProfileService.refreshAndAwaitAvailableProfiles();
            deepStrictEqual(terminalProfileService.availableProfiles, [powershellProfile]);
            deepStrictEqual(terminalProfileService.contributedProfiles, [jsdebugProfile]);
        });
    });

    test('should get profiles from remoteTerminalService when there is a remote authority', async () => {
        instantiationService.stub(IWorkbenchEnvironmentService, { remoteAuthority: 'fakeremote' });
        terminalProfileService = store.add(instantiationService.createInstance(TestTerminalProfileService));
        await terminalProfileService.hasRefreshedProfiles;
        deepStrictEqual(terminalProfileService.availableProfiles, []);
        deepStrictEqual(terminalProfileService.contributedProfiles, [jsdebugProfile]);
        terminalInstanceService.setProfiles('fakeremote', [powershellProfile]);
        await terminalProfileService.refreshAndAwaitAvailableProfiles();
        deepStrictEqual(terminalProfileService.availableProfiles, [powershellProfile]);
        deepStrictEqual(terminalProfileService.contributedProfiles, [jsdebugProfile]);
    });

    test('should fire onDidChangeAvailableProfiles only when available profiles have changed via user config', async () => {
        powershellProfile.icon = Codicon.lightBulb;
        let calls: ITerminalProfile[][] = [];
        store.add(terminalProfileService.onDidChangeAvailableProfiles((e) => calls.push(e)));
        await configurationService.setUserConfiguration('terminal', {
            integrated: { profiles: { windows: powershellProfile, linux: powershellProfile, osx: powershellProfile } }
        });
        await terminalProfileService.hasRefreshedProfiles;
        deepStrictEqual(calls, [[powershellProfile]]);
        deepStrictEqual(terminalProfileService.availableProfiles, [powershellProfile]);
        deepStrictEqual(terminalProfileService.contributedProfiles, [jsdebugProfile]);
        calls = [];
        await terminalProfileService.refreshAndAwaitAvailableProfiles();
        deepStrictEqual(calls, []);
    });

    test('should fire onDidChangeAvailableProfiles when available or contributed profiles have changed via remote/localTerminalService', async () => {
        powershellProfile.isDefault = false;
        terminalInstanceService.setProfiles(undefined, [powershellProfile]);
        const calls: ITerminalProfile[][] = [];
        store.add(terminalProfileService.onDidChangeAvailableProfiles((e) => calls.push(e)));
        await terminalProfileService.hasRefreshedProfiles;
        deepStrictEqual(calls, [[powershellProfile]]);
        deepStrictEqual(terminalProfileService.availableProfiles, [powershellProfile]);
        deepStrictEqual(terminalProfileService.contributedProfiles, [jsdebugProfile]);
    });

    test('should call refreshAvailableProfiles _onDidChangeExtensions', async () => {
        extensionService._onDidChangeExtensions.fire();
        const calls: ITerminalProfile[][] = [];
        store.add(terminalProfileService.onDidChangeAvailableProfiles((e) => calls.push(e)));
        await terminalProfileService.hasRefreshedProfiles;
        deepStrictEqual(calls, [[powershellProfile]]);
        deepStrictEqual(terminalProfileService.availableProfiles, [powershellProfile]);
        deepStrictEqual(terminalProfileService.contributedProfiles, [jsdebugProfile]);
    });

    test('should unregister terminal profile providers', () => {
        const firstProvider = { createContributedTerminalProfile: () => Promise.resolve(undefined) };
        const secondProvider = { createContributedTerminalProfile: () => Promise.resolve(undefined) };
        const registration = terminalProfileService.registerTerminalProfileProvider(
            'first.extension',
            'profile',
            firstProvider
        );
        store.add(
            terminalProfileService.registerTerminalProfileProvider('second.extension', 'profile', secondProvider)
        );

        registration.dispose();

        deepStrictEqual(terminalProfileService.getContributedProfileProvider('first.extension', 'profile'), undefined);
        deepStrictEqual(
            terminalProfileService.getContributedProfileProvider('second.extension', 'profile'),
            secondProvider
        );
    });

    suite('Profiles Quickpick', () => {
        let quickInputService: MockQuickInputService;
        let mockTerminalProfileService: MockTerminalProfileService;
        let terminalProfileQuickpick: TestTerminalProfileQuickpick;
        setup(() => {
            quickInputService = new MockQuickInputService();
            mockTerminalProfileService = new MockTerminalProfileService();
            instantiationService.stub(IQuickInputService, quickInputService);
            instantiationService.stub(ITerminalProfileService, mockTerminalProfileService);
            terminalProfileQuickpick = instantiationService.createInstance(TestTerminalProfileQuickpick);
        });
        test('setDefault', async () => {
            powershellProfile.isDefault = false;
            mockTerminalProfileService.setProfiles([powershellProfile], [jsdebugProfile]);
            mockTerminalProfileService.setDefaultProfileName(jsdebugProfile.title);
            const result = await terminalProfileQuickpick.showAndGetResult('setDefault');
            deepStrictEqual(result, powershellProfile.profileName);
        });
        test('setDefault to contributed', async () => {
            mockTerminalProfileService.setDefaultProfileName(powershellProfile.profileName);
            quickInputService.setPick(jsdebugPick);
            const result = await terminalProfileQuickpick.showAndGetResult('setDefault');
            const expected = {
                config: {
                    extensionIdentifier: jsdebugProfile.extensionIdentifier,
                    id: jsdebugProfile.id,
                    options: { color: undefined, icon: 'debug' },
                    title: jsdebugProfile.title
                },
                keyMods: undefined
            };
            deepStrictEqual(result, expected);
        });

        test('createInstance', async () => {
            mockTerminalProfileService.setDefaultProfileName(powershellProfile.profileName);
            const pick = { ...powershellPick, keyMods: { alt: true, ctrlCmd: false, shift: false } };
            quickInputService.setPick(pick);
            const result = await terminalProfileQuickpick.showAndGetResult('createInstance');
            deepStrictEqual(result, {
                config: powershellProfile,
                keyMods: { alt: true, ctrlCmd: false, shift: false }
            });
        });

        test('createInstance with contributed', async () => {
            const pick = { ...jsdebugPick, keyMods: { alt: true, ctrlCmd: false, shift: true } };
            quickInputService.setPick(pick);
            const result = await terminalProfileQuickpick.showAndGetResult('createInstance');
            const expected = {
                config: {
                    extensionIdentifier: jsdebugProfile.extensionIdentifier,
                    id: jsdebugProfile.id,
                    options: { color: undefined, icon: 'debug' },
                    title: jsdebugProfile.title
                },
                keyMods: { alt: true, ctrlCmd: false, shift: true }
            };
            deepStrictEqual(result, expected);
        });
    });
});
