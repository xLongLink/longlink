/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'assert';
import '@/vs/workbench/services/keybinding/browser/keyboardLayouts/en.darwin.js';
import '@/vs/workbench/services/keybinding/browser/keyboardLayouts/de.darwin.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@web/tests/editor/core/common/utils.js';
import { ICommandService } from '@/vs/platform/commands/common/commands.js';
import { IConfigurationService } from '@/vs/platform/configuration/common/configuration.js';
import { INotificationService } from '@/vs/platform/notification/common/notification.js';
import { IStorageService } from '@/vs/platform/storage/common/storage.js';
import { TestConfigurationService } from '@web/tests/editor/platform/configuration/common/testConfigurationService.js';
import { TestInstantiationService } from '@web/tests/editor/platform/instantiation/common/instantiationServiceMock.js';
import { TestNotificationService } from '@web/tests/editor/platform/notification/common/testNotificationService.js';

import { KeyboardLayoutContribution } from '@/vs/workbench/services/keybinding/browser/keyboardLayouts/_.contribution.js';
import { BrowserKeyboardMapperFactoryBase } from '@/vs/workbench/services/keybinding/browser/keyboardLayoutService.js';
import { IKeymapInfo, KeymapInfo } from '@/vs/workbench/services/keybinding/common/keymapInfo.js';
import { TestStorageService } from '@web/tests/editor/workbench/common/workbenchTestServices.js';

class TestKeyboardMapperFactory extends BrowserKeyboardMapperFactoryBase {
    constructor(
        configurationService: IConfigurationService,
        _notificationService: INotificationService,
        _storageService: IStorageService,
        _commandService: ICommandService
    ) {
        // super(notificationService, storageService, commandService);
        super(configurationService);

        const keymapInfos: IKeymapInfo[] = KeyboardLayoutContribution.INSTANCE.layoutInfos;
        this._keymapInfos.push(
            ...keymapInfos.map(
                (info) => new KeymapInfo(info.layout, info.secondaryLayouts, info.mapping, info.isUserKeyboardLayout)
            )
        );
        this._mru = this._keymapInfos;
        this._initialized = true;
        this.setLayoutFromBrowserAPI();
        const usLayout = this.getUSStandardLayout();
        if (usLayout) {
            this.setActiveKeyMapping(usLayout.mapping);
        }
    }
}

suite('keyboard layout loader', () => {
    const ds = ensureNoDisposablesAreLeakedInTestSuite();
    let instantiationService: TestInstantiationService;
    let instance: TestKeyboardMapperFactory;

    setup(() => {
        instantiationService = new TestInstantiationService();
        const storageService = new TestStorageService();
        const notitifcationService = instantiationService.stub(INotificationService, new TestNotificationService());
        const configurationService = instantiationService.stub(IConfigurationService, new TestConfigurationService());
        const commandService = instantiationService.stub(ICommandService, {});

        ds.add(instantiationService);
        ds.add(storageService);

        instance = new TestKeyboardMapperFactory(
            configurationService,
            notitifcationService,
            storageService,
            commandService
        );
        ds.add(instance);
    });

    teardown(() => {
        instantiationService.dispose();
    });

    test('load default US keyboard layout', () => {
        assert.notStrictEqual(instance.activeKeyboardLayout, null);
    });

    test('isKeyMappingActive', () => {
        instance.setUSKeyboardLayout();
        assert.strictEqual(
            instance.isKeyMappingActive({
                KeyA: {
                    value: 'a',
                    valueIsDeadKey: false,
                    withShift: 'A',
                    withShiftIsDeadKey: false,
                    withAltGr: 'å',
                    withAltGrIsDeadKey: false,
                    withShiftAltGr: 'Å',
                    withShiftAltGrIsDeadKey: false
                }
            }),
            true
        );

        assert.strictEqual(
            instance.isKeyMappingActive({
                KeyA: {
                    value: 'a',
                    valueIsDeadKey: false,
                    withShift: 'A',
                    withShiftIsDeadKey: false,
                    withAltGr: 'å',
                    withAltGrIsDeadKey: false,
                    withShiftAltGr: 'Å',
                    withShiftAltGrIsDeadKey: false
                },
                KeyZ: {
                    value: 'z',
                    valueIsDeadKey: false,
                    withShift: 'Z',
                    withShiftIsDeadKey: false,
                    withAltGr: 'Ω',
                    withAltGrIsDeadKey: false,
                    withShiftAltGr: '¸',
                    withShiftAltGrIsDeadKey: false
                }
            }),
            true
        );

        assert.strictEqual(
            instance.isKeyMappingActive({
                KeyZ: {
                    value: 'y',
                    valueIsDeadKey: false,
                    withShift: 'Y',
                    withShiftIsDeadKey: false,
                    withAltGr: '¥',
                    withAltGrIsDeadKey: false,
                    withShiftAltGr: 'Ÿ',
                    withShiftAltGrIsDeadKey: false
                }
            }),
            false
        );
    });

    test('Switch keymapping', () => {
        instance.setActiveKeyMapping({
            KeyZ: {
                value: 'y',
                valueIsDeadKey: false,
                withShift: 'Y',
                withShiftIsDeadKey: false,
                withAltGr: '¥',
                withAltGrIsDeadKey: false,
                withShiftAltGr: 'Ÿ',
                withShiftAltGrIsDeadKey: false
            }
        });
        assert.strictEqual(!!instance.activeKeyboardLayout!.isUSStandard, false);
        assert.strictEqual(
            instance.isKeyMappingActive({
                KeyZ: {
                    value: 'y',
                    valueIsDeadKey: false,
                    withShift: 'Y',
                    withShiftIsDeadKey: false,
                    withAltGr: '¥',
                    withAltGrIsDeadKey: false,
                    withShiftAltGr: 'Ÿ',
                    withShiftAltGrIsDeadKey: false
                }
            }),
            true
        );

        instance.setUSKeyboardLayout();
        assert.strictEqual(instance.activeKeyboardLayout!.isUSStandard, true);
    });

    test('Switch keyboard layout info', () => {
        instance.setKeyboardLayout('com.apple.keylayout.German');
        assert.strictEqual(!!instance.activeKeyboardLayout!.isUSStandard, false);
        assert.strictEqual(
            instance.isKeyMappingActive({
                KeyZ: {
                    value: 'y',
                    valueIsDeadKey: false,
                    withShift: 'Y',
                    withShiftIsDeadKey: false,
                    withAltGr: '¥',
                    withAltGrIsDeadKey: false,
                    withShiftAltGr: 'Ÿ',
                    withShiftAltGrIsDeadKey: false
                }
            }),
            true
        );

        instance.setUSKeyboardLayout();
        assert.strictEqual(instance.activeKeyboardLayout!.isUSStandard, true);
    });
});
