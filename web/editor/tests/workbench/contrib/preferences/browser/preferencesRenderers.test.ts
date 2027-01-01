/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { toDisposable } from '@/vs/base/common/lifecycle.js';
import { PolicyCategory } from '@/vs/base/common/policy.js';
import { upcastPartial } from '@web/editor/tests/core/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@web/editor/tests/core/common/utils.js';
import { ITextEditorModel } from '@/vs/editor/common/services/resolverService.js';
import { createTestCodeEditor } from '@web/editor/tests/editor/browser/testCodeEditor.js';
import { createTextModel } from '@web/editor/tests/editor/common/testTextModel.js';
import { ConfigurationTarget, IConfigurationValue } from '@/vs/platform/configuration/common/configuration.js';
import {
    Extensions,
    IConfigurationNode,
    IConfigurationRegistry
} from '@/vs/platform/configuration/common/configurationRegistry.js';
import { IMarkerService, MarkerSeverity, MarkerTag } from '@/vs/platform/markers/common/markers.js';
import { MarkerService } from '@/vs/platform/markers/common/markerService.js';
import { Registry } from '@/vs/platform/registry/common/platform.js';
import { TestConfigurationService } from '@web/editor/tests/platform/configuration/common/testConfigurationService.js';

import { UserSettingsRenderer } from '@/vs/workbench/contrib/preferences/browser/preferencesRenderers.js';
import { SettingsEditorModel } from '@/vs/workbench/services/preferences/common/preferencesModels.js';
import { workbenchInstantiationService } from '@web/editor/tests/workbench/browser/workbenchTestServices.js';

suite('Settings JSON policy descriptions', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    for (const customDescription of [true, false]) {
        test(`explains overridden JSON values with ${customDescription ? 'setting-specific' : 'generic'} policy text`, async () => {
            const key = 'test.policyDescription';
            const registry = Registry.as<IConfigurationRegistry>(Extensions.Configuration);
            const configurationNode: IConfigurationNode = {
                id: 'policyDescriptionTest',
                properties: {
                    [key]: {
                        type: 'string',
                        default: '',
                        policyValueDescription: customDescription
                            ? (policyValue) => `Managed value: ${String(policyValue)}`
                            : undefined,
                        policy: {
                            name: 'TestPolicyDescription',
                            category: PolicyCategory.Extensions,
                            minimumVersion: '1.0',
                            localization: {
                                description: { key: 'test.policyDescription', value: 'Test policy description' }
                            }
                        }
                    }
                }
            };
            registry.registerConfiguration(configurationNode);
            store.add(toDisposable(() => registry.deregisterConfigurations([configurationNode])));
            const policy = new TestConfigurationService({ [key]: 'opus' });
            const configuration = new (class extends TestConfigurationService {
                isSettingAppliedForAllProfiles(): boolean {
                    return false;
                }
                override inspect<T>(setting: string): IConfigurationValue<T> {
                    const result = super.inspect<T>(setting);
                    const policyValue = policy.getValue<T>(setting);
                    return { ...result, policyValue, value: policyValue ?? result.value };
                }
            })({ [key]: 'gemini' });
            store.add(policy.onDidChangeConfigurationEmitter);
            store.add(configuration.onDidChangeConfigurationEmitter);
            const instantiationService = workbenchInstantiationService(
                { configurationService: () => configuration },
                store
            );
            const markers = store.add(new MarkerService());
            instantiationService.stub(IMarkerService, markers);
            const text = `{\n\t"${key}": "gemini"\n}`;
            const textModel = store.add(createTextModel(text, 'jsonc'));
            const editor = store.add(createTestCodeEditor(textModel));
            const settings = store.add(
                new SettingsEditorModel(
                    { object: upcastPartial<ITextEditorModel>({ textEditorModel: textModel }), dispose() {} },
                    ConfigurationTarget.USER_LOCAL
                )
            );
            const renderer = store.add(instantiationService.createInstance(UserSettingsRenderer, editor, settings));
            renderer.render();
            const managed = markers
                .read({ resource: textModel.uri, owner: 'UnsupportedSettingsRenderer' })
                .map(({ message, severity, tags }) => ({ message, severity, tags }));
            await policy.setUserConfiguration(key, undefined);
            renderer.render();
            assert.deepStrictEqual(
                {
                    managed,
                    removed: markers.read({ resource: textModel.uri, owner: 'UnsupportedSettingsRenderer' }),
                    saved: textModel.getValue()
                },
                {
                    managed: [
                        {
                            message: customDescription
                                ? 'Managed value: opus'
                                : 'This setting cannot be applied because it is configured in the system policy.',
                            severity: MarkerSeverity.Hint,
                            tags: [MarkerTag.Unnecessary]
                        }
                    ],
                    removed: [],
                    saved: text
                }
            );
        });
    }
});
