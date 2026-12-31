/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { VSBuffer } from '@vswork/core/common/buffer.js';
import * as json from '@vswork/core/common/json.js';
import { KeybindingParser } from '@vswork/core/common/keybindingParser.js';
import { KeyCodeChord } from '@vswork/core/common/keybindings.js';
import { KeyCode } from '@vswork/core/common/keyCodes.js';
import { Schemas } from '@vswork/core/common/network.js';
import { OS } from '@vswork/core/common/platform.js';
import { joinPath } from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { ContextKeyExpr } from '@vswork/platform/contextkey/common/contextkey.js';
import { IEnvironmentService } from '@vswork/platform/environment/common/environment.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { FileService } from '@vswork/platform/files/common/fileService.js';
import { InMemoryFileSystemProvider } from '@vswork/platform/files/common/inMemoryFilesystemProvider.js';
import { IKeybindingService, IUserFriendlyKeybinding } from '@vswork/platform/keybinding/common/keybinding.js';
import { ResolvedKeybindingItem } from '@vswork/platform/keybinding/common/resolvedKeybindingItem.js';
import { USLayoutResolvedKeybinding } from '@vswork/platform/keybinding/common/usLayoutResolvedKeybinding.js';
import { NullLogService } from '@vswork/platform/log/common/log.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { UriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentityService.js';
import { FileUserDataProvider } from '@vswork/platform/userData/common/fileUserDataProvider.js';
import { UserDataProfilesService } from '@vswork/platform/userDataProfile/common/userDataProfile.js';

import { KeybindingsEditingService } from '../../../../../../src/vs/workbench/services/keybinding/common/keybindingEditing.js';
import { ITextFileService } from '../../../../../../src/vs/workbench/services/textfile/common/textfiles.js';
import { IUserDataProfileService } from '../../../../../../src/vs/workbench/services/userDataProfile/common/userDataProfile.js';
import { UserDataProfileService } from '../../../../../../src/vs/workbench/services/userDataProfile/common/userDataProfileService.js';
import { TestEnvironmentService, workbenchInstantiationService } from '../../../browser/workbenchTestServices.js';

interface Modifiers {
    metaKey?: boolean;
    ctrlKey?: boolean;
    altKey?: boolean;
    shiftKey?: boolean;
}

const ROOT = URI.file('tests').with({ scheme: 'vscode-tests' });

suite('KeybindingsEditing', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();
    let instantiationService: TestInstantiationService;
    let fileService: IFileService;
    let environmentService: IEnvironmentService;
    let userDataProfileService: IUserDataProfileService;
    let testObject: KeybindingsEditingService;

    setup(async () => {
        environmentService = TestEnvironmentService;

        const logService = new NullLogService();
        fileService = disposables.add(new FileService(logService));
        const fileSystemProvider = disposables.add(new InMemoryFileSystemProvider());
        disposables.add(fileService.registerProvider(ROOT.scheme, fileSystemProvider));

        const userFolder = joinPath(ROOT, 'User');
        await fileService.createFolder(userFolder);

        const configService = new TestConfigurationService();
        void configService.setUserConfiguration('files', { eol: '\n' });

        const uriIdentityService = disposables.add(new UriIdentityService(fileService));
        const userDataProfilesService = disposables.add(
            new UserDataProfilesService(environmentService, fileService, uriIdentityService, logService)
        );
        userDataProfileService = disposables.add(new UserDataProfileService(userDataProfilesService.defaultProfile));
        disposables.add(
            fileService.registerProvider(
                Schemas.vscodeUserData,
                disposables.add(
                    new FileUserDataProvider(
                        ROOT.scheme,
                        fileSystemProvider,
                        Schemas.vscodeUserData,
                        userDataProfilesService,
                        uriIdentityService,
                        new NullLogService()
                    )
                )
            )
        );

        instantiationService = workbenchInstantiationService(
            {
                fileService: () => fileService,
                configurationService: () => configService,
                environmentService: () => environmentService
            },
            disposables
        );

        instantiationService.stub(IKeybindingService, 'resolveUserBinding', (key: string) => {
            const parsed = KeybindingParser.parseKeybinding(key);
            return parsed ? USLayoutResolvedKeybinding.resolveKeybinding(parsed, OS) : [];
        });
        testObject = disposables.add(instantiationService.createInstance(KeybindingsEditingService));
    });

    test('errors cases - parse errors', async () => {
        await fileService.writeFile(
            userDataProfileService.currentProfile.keybindingsResource,
            VSBuffer.fromString(',,,,,,,,,,,,,,')
        );
        try {
            await testObject.editKeybinding(
                aResolvedKeybindingItem({ firstChord: { keyCode: KeyCode.Escape } }),
                'alt+c',
                undefined
            );
            assert.fail('Should fail with parse errors');
        } catch (error) {
            assert.strictEqual(
                (error as Error).message,
                'Unable to write to the keybindings configuration file. Please open it to correct errors/warnings in the file and try again.'
            );
        }
    });

    test('errors cases - parse errors 2', async () => {
        await fileService.writeFile(
            userDataProfileService.currentProfile.keybindingsResource,
            VSBuffer.fromString('[{"key": }]')
        );
        try {
            await testObject.editKeybinding(
                aResolvedKeybindingItem({ firstChord: { keyCode: KeyCode.Escape } }),
                'alt+c',
                undefined
            );
            assert.fail('Should fail with parse errors');
        } catch (error) {
            assert.strictEqual(
                (error as Error).message,
                'Unable to write to the keybindings configuration file. Please open it to correct errors/warnings in the file and try again.'
            );
        }
    });

    test('errors cases - dirty', () => {
        instantiationService.stub(ITextFileService, 'isDirty', true);
        return testObject
            .editKeybinding(aResolvedKeybindingItem({ firstChord: { keyCode: KeyCode.Escape } }), 'alt+c', undefined)
            .then(
                () => assert.fail('Should fail with dirty error'),
                (error) =>
                    assert.strictEqual(
                        (error as Error).message,
                        'Unable to write because the keybindings configuration file has unsaved changes. Please save it first and then try again.'
                    )
            );
    });

    test('errors cases - did not find an array', async () => {
        await fileService.writeFile(
            userDataProfileService.currentProfile.keybindingsResource,
            VSBuffer.fromString('{"key": "alt+c", "command": "hello"}')
        );
        try {
            await testObject.editKeybinding(
                aResolvedKeybindingItem({ firstChord: { keyCode: KeyCode.Escape } }),
                'alt+c',
                undefined
            );
            assert.fail('Should fail');
        } catch (error) {
            assert.strictEqual(
                (error as Error).message,
                'Unable to write to the keybindings configuration file. It has an object which is not of type Array. Please open the file to clean up and try again.'
            );
        }
    });

    test('edit a default keybinding to an empty file', async () => {
        await fileService.writeFile(userDataProfileService.currentProfile.keybindingsResource, VSBuffer.fromString(''));
        const expected: IUserFriendlyKeybinding[] = [
            { key: 'alt+c', command: 'a' },
            { key: 'escape', command: '-a' }
        ];
        await testObject.editKeybinding(
            aResolvedKeybindingItem({ firstChord: { keyCode: KeyCode.Escape }, command: 'a' }),
            'alt+c',
            undefined
        );
        assert.deepStrictEqual(await getUserKeybindings(), expected);
    });

    test('edit a default keybinding to an empty array', async () => {
        await writeToKeybindingsFile();
        const expected: IUserFriendlyKeybinding[] = [
            { key: 'alt+c', command: 'a' },
            { key: 'escape', command: '-a' }
        ];
        await testObject.editKeybinding(
            aResolvedKeybindingItem({ firstChord: { keyCode: KeyCode.Escape }, command: 'a' }),
            'alt+c',
            undefined
        );
        return assert.deepStrictEqual(await getUserKeybindings(), expected);
    });

    test('edit a default keybinding in an existing array', async () => {
        await writeToKeybindingsFile({ command: 'b', key: 'shift+c' });
        const expected: IUserFriendlyKeybinding[] = [
            { key: 'shift+c', command: 'b' },
            { key: 'alt+c', command: 'a' },
            { key: 'escape', command: '-a' }
        ];
        await testObject.editKeybinding(
            aResolvedKeybindingItem({ firstChord: { keyCode: KeyCode.Escape }, command: 'a' }),
            'alt+c',
            undefined
        );
        return assert.deepStrictEqual(await getUserKeybindings(), expected);
    });

    test('add another keybinding', async () => {
        const expected: IUserFriendlyKeybinding[] = [{ key: 'alt+c', command: 'a' }];
        await testObject.addKeybinding(
            aResolvedKeybindingItem({ firstChord: { keyCode: KeyCode.Escape }, command: 'a' }),
            'alt+c',
            undefined
        );
        return assert.deepStrictEqual(await getUserKeybindings(), expected);
    });

    test('add a keybinding preserves command arguments and the system-wide flag', async () => {
        const expected: IUserFriendlyKeybinding[] = [
            {
                key: 'ctrl+cmd+a',
                command: 'workbench.action.openAgentsWindow',
                args: { source: 'keyboardShortcut' },
                systemWide: true
            }
        ];
        const keybinding = new ResolvedKeybindingItem(
            undefined,
            'workbench.action.openAgentsWindow',
            { source: 'keyboardShortcut' },
            undefined,
            false,
            null,
            false,
            true
        );

        await testObject.addKeybinding(keybinding, 'ctrl+cmd+a', undefined);

        assert.deepStrictEqual(await getUserKeybindings(), expected);
    });

    test('add a new default keybinding', async () => {
        const expected: IUserFriendlyKeybinding[] = [{ key: 'alt+c', command: 'a' }];
        await testObject.addKeybinding(aResolvedKeybindingItem({ command: 'a' }), 'alt+c', undefined);
        return assert.deepStrictEqual(await getUserKeybindings(), expected);
    });

    test('add a new default keybinding using edit', async () => {
        const expected: IUserFriendlyKeybinding[] = [{ key: 'alt+c', command: 'a' }];
        await testObject.editKeybinding(aResolvedKeybindingItem({ command: 'a' }), 'alt+c', undefined);
        assert.deepStrictEqual(await getUserKeybindings(), expected);
    });

    test('edit an user keybinding', async () => {
        await writeToKeybindingsFile({ key: 'escape', command: 'b' });
        const expected: IUserFriendlyKeybinding[] = [{ key: 'alt+c', command: 'b' }];
        await testObject.editKeybinding(
            aResolvedKeybindingItem({ firstChord: { keyCode: KeyCode.Escape }, command: 'b', isDefault: false }),
            'alt+c',
            undefined
        );
        assert.deepStrictEqual(await getUserKeybindings(), expected);
    });

    test('edit an user keybinding with more than one element', async () => {
        await writeToKeybindingsFile({ key: 'escape', command: 'b' }, { key: 'alt+shift+g', command: 'c' });
        const expected: IUserFriendlyKeybinding[] = [
            { key: 'alt+c', command: 'b' },
            { key: 'alt+shift+g', command: 'c' }
        ];
        await testObject.editKeybinding(
            aResolvedKeybindingItem({ firstChord: { keyCode: KeyCode.Escape }, command: 'b', isDefault: false }),
            'alt+c',
            undefined
        );
        assert.deepStrictEqual(await getUserKeybindings(), expected);
    });

    test('edit a default system-wide keybinding adds a user keybinding that is not system-wide', async () => {
        const expected: IUserFriendlyKeybinding[] = [
            { key: 'alt+c', command: 'a' },
            { key: 'escape', command: '-a' }
        ];
        await testObject.editKeybinding(
            aResolvedKeybindingItem({ firstChord: { keyCode: KeyCode.Escape }, command: 'a', systemWide: true }),
            'alt+c',
            undefined
        );
        assert.deepStrictEqual(await getUserKeybindings(), expected);
    });

    test('edit a user keybinding preserves systemWide on other entries', async () => {
        await writeToKeybindingsFile(
            { key: 'escape', command: 'b' },
            { key: 'alt+shift+g', command: 'c', systemWide: true }
        );
        const expected: IUserFriendlyKeybinding[] = [
            { key: 'alt+c', command: 'b' },
            { key: 'alt+shift+g', command: 'c', systemWide: true }
        ];
        await testObject.editKeybinding(
            aResolvedKeybindingItem({ firstChord: { keyCode: KeyCode.Escape }, command: 'b', isDefault: false }),
            'alt+c',
            undefined
        );
        assert.deepStrictEqual(await getUserKeybindings(), expected);
    });

    for (const operation of ['edit', 'remove', 'reset'] as const) {
        test(`${operation} the last matching binding preserves siblings with different keys, arguments, conditions, or scope`, async () => {
            const selected: IUserFriendlyKeybinding = {
                key: 'escape',
                command: 'a',
                when: 'editorTextFocus',
                args: { value: 1 },
                systemWide: true
            };
            const siblings: IUserFriendlyKeybinding[] = [
                { ...selected, key: 'alt+c' },
                { ...selected, args: { value: 2 } },
                { ...selected, when: 'terminalFocus' },
                { ...selected, systemWide: false },
                { ...selected }
            ];
            const laterSibling =
                operation === 'edit'
                    ? { ...selected, key: 'alt+c' }
                    : operation === 'remove'
                      ? { ...selected, args: { value: 2 } }
                      : { ...selected, systemWide: false };
            await writeToKeybindingsFile(...siblings, selected, laterSibling);
            const binding = new ResolvedKeybindingItem(
                aResolvedKeybindingItem({ firstChord: { keyCode: KeyCode.Escape } }).resolvedKeybinding,
                'a',
                { value: 1 },
                ContextKeyExpr.has('editorTextFocus'),
                false,
                null,
                false,
                true
            );
            if (operation === 'edit') {
                await testObject.editKeybinding(binding, 'alt+x', 'terminalFocus');
            } else if (operation === 'remove') {
                await testObject.removeKeybinding(binding);
            } else {
                await testObject.resetKeybinding(binding);
            }
            assert.deepStrictEqual(await getUserKeybindings(), [
                ...siblings,
                ...(operation === 'edit' ? [{ ...selected, key: 'alt+x', when: 'terminalFocus' }] : []),
                laterSibling
            ]);
        });
    }

    test('remove a default keybinding', async () => {
        const expected: IUserFriendlyKeybinding[] = [{ key: 'alt+c', command: '-a' }];
        await testObject.removeKeybinding(
            aResolvedKeybindingItem({
                command: 'a',
                firstChord: { keyCode: KeyCode.KeyC, modifiers: { altKey: true } }
            })
        );
        assert.deepStrictEqual(await getUserKeybindings(), expected);
    });

    test('remove a default keybinding should not ad duplicate entries', async () => {
        const expected: IUserFriendlyKeybinding[] = [{ key: 'alt+c', command: '-a' }];
        await testObject.removeKeybinding(
            aResolvedKeybindingItem({
                command: 'a',
                firstChord: { keyCode: KeyCode.KeyC, modifiers: { altKey: true } }
            })
        );
        await testObject.removeKeybinding(
            aResolvedKeybindingItem({
                command: 'a',
                firstChord: { keyCode: KeyCode.KeyC, modifiers: { altKey: true } }
            })
        );
        await testObject.removeKeybinding(
            aResolvedKeybindingItem({
                command: 'a',
                firstChord: { keyCode: KeyCode.KeyC, modifiers: { altKey: true } }
            })
        );
        await testObject.removeKeybinding(
            aResolvedKeybindingItem({
                command: 'a',
                firstChord: { keyCode: KeyCode.KeyC, modifiers: { altKey: true } }
            })
        );
        await testObject.removeKeybinding(
            aResolvedKeybindingItem({
                command: 'a',
                firstChord: { keyCode: KeyCode.KeyC, modifiers: { altKey: true } }
            })
        );
        assert.deepStrictEqual(await getUserKeybindings(), expected);
    });

    test('remove a user keybinding', async () => {
        await writeToKeybindingsFile({ key: 'alt+c', command: 'b' });
        await testObject.removeKeybinding(
            aResolvedKeybindingItem({
                command: 'b',
                firstChord: { keyCode: KeyCode.KeyC, modifiers: { altKey: true } },
                isDefault: false
            })
        );
        assert.deepStrictEqual(await getUserKeybindings(), []);
    });

    test('reset an edited keybinding', async () => {
        await writeToKeybindingsFile({ key: 'alt+c', command: 'b' });
        await testObject.resetKeybinding(
            aResolvedKeybindingItem({
                command: 'b',
                firstChord: { keyCode: KeyCode.KeyC, modifiers: { altKey: true } },
                isDefault: false
            })
        );
        assert.deepStrictEqual(await getUserKeybindings(), []);
    });

    test('reset a removed keybinding', async () => {
        await writeToKeybindingsFile({ key: 'alt+c', command: '-b' });
        await testObject.resetKeybinding(aResolvedKeybindingItem({ command: 'b', isDefault: false }));
        assert.deepStrictEqual(await getUserKeybindings(), []);
    });

    test('reset multiple removed keybindings', async () => {
        await writeToKeybindingsFile({ key: 'alt+c', command: '-b' });
        await writeToKeybindingsFile({ key: 'alt+shift+c', command: '-b' });
        await writeToKeybindingsFile({ key: 'escape', command: '-b' });
        await testObject.resetKeybinding(aResolvedKeybindingItem({ command: 'b', isDefault: false }));
        assert.deepStrictEqual(await getUserKeybindings(), []);
    });

    test('add a new keybinding to unassigned keybinding', async () => {
        await writeToKeybindingsFile({ key: 'alt+c', command: '-a' });
        const expected: IUserFriendlyKeybinding[] = [
            { key: 'alt+c', command: '-a' },
            { key: 'shift+alt+c', command: 'a' }
        ];
        await testObject.editKeybinding(
            aResolvedKeybindingItem({ command: 'a', isDefault: false }),
            'shift+alt+c',
            undefined
        );
        assert.deepStrictEqual(await getUserKeybindings(), expected);
    });

    test('add when expression', async () => {
        await writeToKeybindingsFile({ key: 'alt+c', command: '-a' });
        const expected: IUserFriendlyKeybinding[] = [
            { key: 'alt+c', command: '-a' },
            { key: 'shift+alt+c', command: 'a', when: 'editorTextFocus' }
        ];
        await testObject.editKeybinding(
            aResolvedKeybindingItem({ command: 'a', isDefault: false }),
            'shift+alt+c',
            'editorTextFocus'
        );
        assert.deepStrictEqual(await getUserKeybindings(), expected);
    });

    test('update command and when expression', async () => {
        await writeToKeybindingsFile({ key: 'alt+c', command: '-a', when: 'editorTextFocus && !editorReadonly' });
        const expected: IUserFriendlyKeybinding[] = [
            { key: 'alt+c', command: '-a', when: 'editorTextFocus && !editorReadonly' },
            { key: 'shift+alt+c', command: 'a', when: 'editorTextFocus' }
        ];
        await testObject.editKeybinding(
            aResolvedKeybindingItem({ command: 'a', isDefault: false }),
            'shift+alt+c',
            'editorTextFocus'
        );
        assert.deepStrictEqual(await getUserKeybindings(), expected);
    });

    test('update when expression', async () => {
        await writeToKeybindingsFile(
            { key: 'alt+c', command: '-a', when: 'editorTextFocus && !editorReadonly' },
            { key: 'shift+alt+c', command: 'a', when: 'editorTextFocus && !editorReadonly' }
        );
        const expected: IUserFriendlyKeybinding[] = [
            { key: 'alt+c', command: '-a', when: 'editorTextFocus && !editorReadonly' },
            { key: 'shift+alt+c', command: 'a', when: 'editorTextFocus' }
        ];
        await testObject.editKeybinding(
            aResolvedKeybindingItem({ command: 'a', isDefault: false, when: 'editorTextFocus && !editorReadonly' }),
            'shift+alt+c',
            'editorTextFocus'
        );
        assert.deepStrictEqual(await getUserKeybindings(), expected);
    });

    test('remove when expression', async () => {
        await writeToKeybindingsFile({ key: 'alt+c', command: '-a', when: 'editorTextFocus && !editorReadonly' });
        const expected: IUserFriendlyKeybinding[] = [
            { key: 'alt+c', command: '-a', when: 'editorTextFocus && !editorReadonly' },
            { key: 'shift+alt+c', command: 'a' }
        ];
        await testObject.editKeybinding(
            aResolvedKeybindingItem({ command: 'a', isDefault: false }),
            'shift+alt+c',
            undefined
        );
        assert.deepStrictEqual(await getUserKeybindings(), expected);
    });

    async function writeToKeybindingsFile(...keybindings: IUserFriendlyKeybinding[]): Promise<void> {
        await fileService.writeFile(
            userDataProfileService.currentProfile.keybindingsResource,
            VSBuffer.fromString(JSON.stringify(keybindings || []))
        );
    }

    async function getUserKeybindings(): Promise<IUserFriendlyKeybinding[]> {
        return json.parse(
            (await fileService.readFile(userDataProfileService.currentProfile.keybindingsResource)).value.toString()
        );
    }

    function aResolvedKeybindingItem({
        command,
        when,
        isDefault,
        firstChord,
        secondChord,
        systemWide
    }: {
        command?: string;
        when?: string;
        isDefault?: boolean;
        firstChord?: { keyCode: KeyCode; modifiers?: Modifiers };
        secondChord?: { keyCode: KeyCode; modifiers?: Modifiers };
        systemWide?: boolean;
    }): ResolvedKeybindingItem {
        const aSimpleKeybinding = function (chord: { keyCode: KeyCode; modifiers?: Modifiers }): KeyCodeChord {
            const { ctrlKey, shiftKey, altKey, metaKey } = chord.modifiers || {
                ctrlKey: false,
                shiftKey: false,
                altKey: false,
                metaKey: false
            };
            return new KeyCodeChord(ctrlKey!, shiftKey!, altKey!, metaKey!, chord.keyCode);
        };
        const chords: KeyCodeChord[] = [];
        if (firstChord) {
            chords.push(aSimpleKeybinding(firstChord));
            if (secondChord) {
                chords.push(aSimpleKeybinding(secondChord));
            }
        }
        const keybinding = chords.length > 0 ? new USLayoutResolvedKeybinding(chords, OS) : undefined;
        return new ResolvedKeybindingItem(
            keybinding,
            command || 'some command',
            null,
            when ? ContextKeyExpr.deserialize(when) : undefined,
            isDefault === undefined ? true : isDefault,
            null,
            false,
            systemWide
        );
    }
});
