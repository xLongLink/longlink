/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import * as DOM from '@vswork/core/browser/dom.js';
import { setARIAContainer } from '@vswork/ui/base/aria/aria.js';
import { SplitView } from '@vswork/ui/base/splitview/splitview.js';
import { ITreeElement } from '@vswork/ui/base/tree/tree.js';
import { asPromise, Delayer, timeout } from '@vswork/core/common/async.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { toDisposable } from '@vswork/core/common/lifecycle.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { runWithFakedTimers } from '@vswork/core/tests/common/timeTravelScheduler.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { ConfigurationTarget } from '@vswork/platform/configuration/common/configuration.js';
import {
    ConfigurationScope,
    Extensions,
    IConfigurationNode,
    IConfigurationRegistry
} from '@vswork/platform/configuration/common/configurationRegistry.js';
import {
    IExtensionGalleryService,
    IExtensionManagementService
} from '@vswork/platform/extensionManagement/common/extensionManagement.js';
import {
    COPILOT_SANDBOX_ALLOW_BYPASS_KEY,
    COPILOT_SANDBOX_ALLOW_DEV_TOOL_ACCESS_KEY,
    COPILOT_SANDBOX_ALLOW_LOCAL_NETWORK_KEY,
    COPILOT_SANDBOX_ALLOW_OUTBOUND_KEY,
    COPILOT_SANDBOX_ENABLED_KEY,
    COPILOT_SANDBOX_LSP_SERVERS_KEY,
    COPILOT_SANDBOX_MCP_SERVERS_KEY,
    IManagedSettingsService,
    NullManagedSettingsService
} from '@vswork/platform/policy/common/copilotManagedSettings.js';
import { IEditorProgressService, IProgressRunner } from '@vswork/platform/progress/common/progress.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';
import { AgentSandboxSettingId } from '@vswork/platform/sandbox/common/settings.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { IUserDataSyncEnablementService } from '@vswork/platform/userDataSync/common/userDataSync.js';
import * as sinon from 'sinon';

import { SuggestEnabledInputWithHistory } from '../../../../../../src/vs/workbench/contrib/codeEditor/browser/suggestEnabledInput/suggestEnabledInput.js';
import {
    SettingsTarget,
    SettingsTargetsWidget
} from '../../../../../../src/vs/workbench/contrib/preferences/browser/preferencesWidgets.js';
import {
    isSettingsSearchUpToDate,
    SettingsEditor2
} from '../../../../../../src/vs/workbench/contrib/preferences/browser/settingsEditor2.js';
import { SettingsTree, SettingTreeRenderers } from '../../../../../../src/vs/workbench/contrib/preferences/browser/settingsTree.js';
import {
    parseQuery,
    SettingsTreeElement,
    SettingsTreeModel,
    SettingsTreeSettingElement
} from '../../../../../../src/vs/workbench/contrib/preferences/browser/settingsTreeModels.js';
import { TOCTree, TOCTreeModel } from '../../../../../../src/vs/workbench/contrib/preferences/browser/tocTree.js';
import { IPreferencesSearchService } from '../../../../../../src/vs/workbench/contrib/preferences/common/preferences.js';
import { ILayoutSettings } from '../../../../../../src/vs/workbench/services/configuration/common/configuration.js';
import {
    IManagedSettingsPresentationService,
    ManagedSettingsPresentationService
} from '../../../../../../src/vs/workbench/services/configuration/common/managedSettingsPresentation.js';
import { IEditorGroupsService } from '../../../../../../src/vs/workbench/services/editor/common/editorGroupsService.js';
import {
    IPreferencesService,
    ISetting,
    ISettingsGroup,
    SettingValueType
} from '../../../../../../src/vs/workbench/services/preferences/common/preferences.js';
import { Settings2EditorModel } from '../../../../../../src/vs/workbench/services/preferences/common/preferencesModels.js';
import { IUserDataSyncWorkbenchService } from '../../../../../../src/vs/workbench/services/userDataSync/common/userDataSync.js';
import { workbenchInstantiationService } from '../../../browser/workbenchTestServices.js';
import { sandboxSettings } from './sandboxSettings.js';

suite('SettingsTargetsWidget', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    test('the focus in the Layout tab goes to the User tab as the tab hides, as no named layout is active anymore, and the focus elsewhere stays', async () => {
        const onDidChangeLayoutSettings = store.add(new Emitter<void>());
        const configuration = new (class extends TestConfigurationService {
            readonly onDidChangeLayoutSettings = onDidChangeLayoutSettings.event;
            layoutSettings: ILayoutSettings | undefined;
        })();
        store.add(configuration.onDidChangeConfigurationEmitter);
        const instantiationService = workbenchInstantiationService(
            { configurationService: () => configuration },
            store
        );
        const parent = DOM.append(document.body, DOM.$('div'));
        store.add(toDisposable(() => parent.remove()));
        const outside = DOM.append(parent, DOM.$('input'));
        const widget = store.add(instantiationService.createInstance(SettingsTargetsWidget, parent, undefined));
        const tab = (label: string) =>
            [...parent.querySelectorAll<HTMLElement>('.action-label')].find((element) =>
                element.textContent?.startsWith(label)
            )!;
        const setLayout = (name: string | undefined) => {
            configuration.layoutSettings = name
                ? { name, resource: URI.file(`/layouts/${name}/settings.json`) }
                : undefined;
            onDidChangeLayoutSettings.fire();
        };
        const focused = () => (DOM.getActiveElement() === outside ? 'outside' : DOM.getActiveElement()?.textContent);

        setLayout('Debug');
        await widget.updateTarget(ConfigurationTarget.LAYOUT);
        tab('Layout').focus();
        setLayout(undefined);
        const tabFocused = { target: widget.settingsTarget, focused: focused() };

        setLayout('Debug');
        await widget.updateTarget(ConfigurationTarget.LAYOUT);
        outside.focus();
        setLayout(undefined);

        assert.deepStrictEqual(
            { tabFocused, focusedElsewhere: { target: widget.settingsTarget, focused: focused() } },
            {
                tabFocused: { target: ConfigurationTarget.USER_LOCAL, focused: 'User' },
                focusedElsewhere: { target: ConfigurationTarget.USER_LOCAL, focused: 'outside' }
            }
        );
    });
});

suite('SettingsEditor2', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();
    const registry = Registry.as<IConfigurationRegistry>(Extensions.Configuration);
    const configurationNode: IConfigurationNode = {
        id: 'managedEditorPresentationTest',
        properties: {
            ...Object.fromEntries(
                Object.entries(sandboxSettings).filter(([, property]) => property.managedSettingsPresentation)
            ),
            'test.managedGeneric': {
                type: 'boolean',
                managedSettingsPresentation: (read) => (read('test.genericPolicy') === false ? false : undefined)
            }
        }
    };
    suiteSetup(() => registry.registerConfiguration(configurationNode));
    suiteTeardown(() => registry.deregisterConfigurations([configurationNode]));

    teardown(() => sinon.restore());

    /* Access private editor state without widening the production API. */
    suite('Settings refresh', () => {
        function createEditor(settingKeys: string[]) {
            const query = '@hasPolicy';
            const configuration = new (class extends TestConfigurationService {
                readonly onDidChangeRestrictedSettings = Event.None;
                readonly onDidChangeLayoutSettings = Event.None;
                isSettingAppliedForAllProfiles(): boolean {
                    return false;
                }
            })();
            store.add(configuration.onDidChangeConfigurationEmitter);
            const managedSettingsChanged = store.add(new Emitter<void>());
            const managedSettings: Record<string, boolean | undefined> = {};
            const instantiationService = workbenchInstantiationService(
                { configurationService: () => configuration },
                store
            );
            instantiationService.stub(IPreferencesService, {});
            instantiationService.stub(IPreferencesSearchService, {});
            instantiationService.stub(IUserDataSyncWorkbenchService, {});
            instantiationService.stub(IUserDataSyncEnablementService, {});
            instantiationService.stub(IExtensionManagementService, {
                onDidInstallExtensions: Event.None,
                onDidUninstallExtension: Event.None
            });
            instantiationService.stub(IExtensionGalleryService, { isEnabled: () => false });
            instantiationService.stub(IEditorProgressService, {
                show: () =>
                    new (class extends mock<IProgressRunner>() {
                        override done(): void {}
                    })()
            });
            instantiationService.stub(
                IManagedSettingsService,
                new (class extends mock<IManagedSettingsService>() {
                    override readonly onDidChangeManagedSettings = managedSettingsChanged.event;
                    override getManagedSettingValue(key: string) {
                        return managedSettings[key];
                    }
                })()
            );
            instantiationService.stub(
                IManagedSettingsPresentationService,
                store.add(instantiationService.createInstance(ManagedSettingsPresentationService))
            );

            const editor = store.add(
                instantiationService.createInstance(
                    class extends SettingsEditor2 {
                        override layout(): void {}
                        override isVisible(): boolean {
                            return true;
                        }
                    },
                    instantiationService.get(IEditorGroupsService).activeGroup
                )
            );
            const root = DOM.append(document.body, DOM.$('.settings-editor'));
            store.add(toDisposable(() => root.remove()));
            setARIAContainer(root);
            const count = DOM.append(root, DOM.$('.settings-count'));
            const input = DOM.append(root, DOM.$('input'));
            const splitView = DOM.append(root, DOM.$('.settings-body'));
            const tree = DOM.append(splitView, DOM.$('.settings-tree-container'));
            let renderedKeys: string[] = [];
            editor['rootElement'] = root;
            editor['countElement'] = count;
            editor['clearFilterLinkContainer'] = DOM.append(root, DOM.$('div'));
            editor['searchWidget'] = new (class extends mock<SuggestEnabledInputWithHistory>() {
                override updateAriaLabel(label: string): void {
                    input.setAttribute('aria-label', label);
                }
            })();
            editor['bodyContainer'] = splitView;
            editor['dimension'] = new DOM.Dimension(900, 600);
            editor['splitView'] = new (class extends mock<SplitView<number>>() {
                override readonly el = splitView;
                override layout(): void {}
                override style(): void {}
                override isViewVisible(): boolean {
                    return true;
                }
                override setViewVisible(): void {}
            })();
            editor['settingsTree'] = new (class extends mock<SettingsTree>() {
                override getHTMLElement(): HTMLElement {
                    return tree;
                }
                override hasElement(): boolean {
                    return true;
                }
                override rerender(): void {}
                override setChildren(
                    _element: SettingsTreeElement | null,
                    children?: Iterable<ITreeElement<SettingsTreeElement>>
                ): void {
                    DOM.clearNode(tree);
                    renderedKeys = [];
                    const render = (children: Iterable<ITreeElement<SettingsTreeElement>>) => {
                        for (const child of children) {
                            if (child.element instanceof SettingsTreeSettingElement) {
                                const row = DOM.append(
                                    tree,
                                    DOM.$('.setting-item-contents', { 'data-key': child.element.setting.key })
                                );
                                DOM.append(row, DOM.$('input'));
                                renderedKeys.push(child.element.setting.key);
                            } else if (child.children) {
                                render(child.children);
                            }
                        }
                    };
                    render(children ?? []);
                }
            })();
            editor['settingRenderers'] = new (class extends mock<SettingTreeRenderers>() {
                override getSettingDOMElementForDOMElement(element: HTMLElement): HTMLElement | null {
                    return element.closest('.setting-item-contents');
                }
                override getDOMElementsForSettingKey(): NodeListOf<HTMLElement> {
                    return tree.querySelectorAll('.setting-item-contents');
                }
            })();
            editor['tocTree'] = new (class extends mock<TOCTree>() {
                override setChildren(): void {}
                override collapseAll(): void {}
                override expandAll(): void {}
                override setFocus(): void {}
                override setSelection(): void {}
            })();
            editor['settingsTargetsWidget'] = new (class extends mock<SettingsTargetsWidget>() {
                override updateLanguageFilterIndicators(): void {}
            })();

            const settings = settingKeys.map(
                (key) =>
                    new (class extends mock<ISetting>() {
                        override key = key;
                        override type = 'boolean';
                        override description = ['Example setting'];
                        override scope = ConfigurationScope.RESOURCE;
                        override tags = [];
                    })()
            );
            editor['defaultSettingsEditorModel'] = new (class extends mock<Settings2EditorModel>() {
                override get settingsGroups(): ISettingsGroup[] {
                    return [
                        new (class extends mock<ISettingsGroup>() {
                            override sections = [];
                        })(),
                        new (class extends mock<ISettingsGroup>() {
                            override sections = [{ settings }];
                        })()
                    ];
                }
            })();
            const viewState = editor['viewState'];
            viewState.query = query;
            viewState.tagFilters = new Set(parseQuery(query).tags);
            const settingsModel = instantiationService.createInstance(SettingsTreeModel, viewState, true);
            editor['settingsTreeModel'].value = settingsModel;
            settingsModel.update({ id: 'root', label: 'Test', settings });
            const tocModel = instantiationService.createInstance(TOCTreeModel, viewState);
            editor['tocTreeModel'] = tocModel;
            tocModel.settingsTreeRoot = settingsModel.root;
            editor['searchResultModel'] = editor['createFilterModel']();
            const searchModel = editor['searchResultModel'];
            tocModel.currentSearchModel = searchModel;
            editor['renderResultCountMessages']();
            editor['refreshTree']();
            const rebuild = sinon.spy(searchModel, 'updateChildren');
            return {
                read: () => ({ keys: renderedKeys, count: count.innerText }),
                managedSettings,
                managedSettingsChanged,
                rebuild
            };
        }

        test('resolved sandbox policies refresh policy-filtered results and removal without configuration changes', () => {
            const keys = [
                AgentSandboxSettingId.AgentSandboxEnabled,
                AgentSandboxSettingId.AgentSandboxAllowUnsandboxedCommands
            ];
            const { managedSettings, managedSettingsChanged, read, rebuild } = createEditor(keys);
            const initial = read().keys;
            managedSettings[COPILOT_SANDBOX_ENABLED_KEY] = true;
            managedSettingsChanged.fire();
            const required = read();
            managedSettingsChanged.fire();
            const unchangedRebuilds = rebuild.callCount;
            managedSettings[COPILOT_SANDBOX_ALLOW_BYPASS_KEY] = true;
            managedSettingsChanged.fire();
            const bypassAllowed = read().keys;
            managedSettings[COPILOT_SANDBOX_ALLOW_BYPASS_KEY] = false;
            managedSettingsChanged.fire();
            const bypassDenied = read().keys;
            delete managedSettings[COPILOT_SANDBOX_ENABLED_KEY];
            delete managedSettings[COPILOT_SANDBOX_ALLOW_BYPASS_KEY];
            managedSettingsChanged.fire();

            assert.deepStrictEqual(
                { initial, required, unchangedRebuilds, bypassAllowed, bypassDenied, removed: read().keys },
                {
                    initial: [],
                    required: { keys, count: '2 Settings Found' },
                    unchangedRebuilds: 1,
                    bypassAllowed: keys.slice(0, 1),
                    bypassDenied: keys,
                    removed: []
                }
            );
        });

        test('outbound policy changes refresh managed results independently of sandbox enablement', () => {
            const key = AgentSandboxSettingId.AgentSandboxAllowNetwork;
            const { managedSettings, managedSettingsChanged, read, rebuild } = createEditor([key]);
            const initial = read().keys;
            managedSettings[COPILOT_SANDBOX_ALLOW_OUTBOUND_KEY] = false;
            managedSettingsChanged.fire();
            const denied = read();
            managedSettingsChanged.fire();
            const unchangedRebuilds = rebuild.callCount;
            managedSettings[COPILOT_SANDBOX_ALLOW_OUTBOUND_KEY] = true;
            managedSettingsChanged.fire();
            const allowed = read().keys;
            managedSettings[COPILOT_SANDBOX_ALLOW_OUTBOUND_KEY] = false;
            managedSettingsChanged.fire();
            delete managedSettings[COPILOT_SANDBOX_ALLOW_OUTBOUND_KEY];
            managedSettingsChanged.fire();

            assert.deepStrictEqual(
                { initial, denied, unchangedRebuilds, allowed, removed: read().keys },
                {
                    initial: [],
                    denied: { keys: [key], count: '1 Setting Found' },
                    unchangedRebuilds: 1,
                    allowed: [],
                    removed: []
                }
            );
        });

        for (const [key, policyKey, managedValue] of [
            [AgentSandboxSettingId.AgentSandboxMcpServers, COPILOT_SANDBOX_MCP_SERVERS_KEY, true],
            [AgentSandboxSettingId.AgentSandboxLspServers, COPILOT_SANDBOX_LSP_SERVERS_KEY, true],
            [AgentSandboxSettingId.AgentSandboxAllowDevToolAccess, COPILOT_SANDBOX_ALLOW_DEV_TOOL_ACCESS_KEY, false],
            [AgentSandboxSettingId.AgentSandboxAllowLocalNetwork, COPILOT_SANDBOX_ALLOW_LOCAL_NETWORK_KEY, false],
            ['test.managedGeneric', 'test.genericPolicy', false]
        ] as const) {
            test(`${key} policy changes refresh managed results and unlock when not restricted`, () => {
                const { managedSettings, managedSettingsChanged, read, rebuild } = createEditor([key]);
                const initial = read().keys;
                managedSettings[policyKey] = managedValue;
                managedSettingsChanged.fire();
                const required = read();
                managedSettingsChanged.fire();
                const unchangedRebuilds = rebuild.callCount;
                managedSettings[policyKey] = !managedValue;
                managedSettingsChanged.fire();
                const optional = read().keys;
                managedSettings[policyKey] = managedValue;
                managedSettingsChanged.fire();
                delete managedSettings[policyKey];
                managedSettingsChanged.fire();

                assert.deepStrictEqual(
                    { initial, required, unchangedRebuilds, optional, removed: read().keys },
                    {
                        initial: [],
                        required: { keys: [key], count: '1 Setting Found' },
                        unchangedRebuilds: 1,
                        optional: [],
                        removed: []
                    }
                );
            });
        }
    });

    suite('Layout settings', () => {
        test('a change is written to the settings target and the named layout that were shown when it was made', () =>
            runWithFakedTimers({ useFakeTimers: true }, async () => {
                const updates: unknown[][] = [];
                const configuration = new (class extends TestConfigurationService {
                    readonly onDidChangeRestrictedSettings = Event.None;
                    readonly onDidChangeLayoutSettings = Event.None;
                    layoutSettings: ILayoutSettings | undefined = {
                        name: 'Debug',
                        resource: URI.file('/layouts/debug/settings.json')
                    };
                    isSettingAppliedForAllProfiles(): boolean {
                        return false;
                    }
                    override updateValue(key: string, value: unknown, ...rest: unknown[]): Promise<void> {
                        return asPromise(() => {
                            updates.push([key, value, ...rest]);
                        });
                    }
                })();
                store.add(configuration.onDidChangeConfigurationEmitter);
                const instantiationService = workbenchInstantiationService(
                    { configurationService: () => configuration },
                    store
                );
                instantiationService.stub(IPreferencesService, {});
                instantiationService.stub(IPreferencesSearchService, {});
                instantiationService.stub(IUserDataSyncWorkbenchService, {});
                instantiationService.stub(IUserDataSyncEnablementService, {});
                instantiationService.stub(IExtensionManagementService, {
                    onDidInstallExtensions: Event.None,
                    onDidUninstallExtension: Event.None
                });
                instantiationService.stub(IExtensionGalleryService, { isEnabled: () => false });
                instantiationService.stub(IManagedSettingsService, new NullManagedSettingsService());
                instantiationService.stub(
                    IManagedSettingsPresentationService,
                    store.add(instantiationService.createInstance(ManagedSettingsPresentationService))
                );
                const editor = store.add(
                    instantiationService.createInstance(
                        class extends SettingsEditor2 {
                            override layout(): void {}
                        },
                        instantiationService.get(IEditorGroupsService).activeGroup
                    )
                );
                let settingsTarget: SettingsTarget = ConfigurationTarget.LAYOUT;
                editor['searchWidget'] = new (class extends mock<SuggestEnabledInputWithHistory>() {
                    override getValue(): string {
                        return '';
                    }
                })();
                editor['settingsTargetsWidget'] = new (class extends mock<SettingsTargetsWidget>() {
                    override get settingsTarget(): SettingsTarget {
                        return settingsTarget;
                    }
                })();
                editor['renderTree'] = () => {};
                editor['reportModifiedSetting'] = () => {};

                // A change made in the Layout tab names the settings file of the layout, so that it is not written to another layout
                editor['onDidChangeSetting'](
                    'test.setting',
                    'debugValue',
                    SettingValueType.String,
                    false,
                    ConfigurationScope.WINDOW
                );
                await timeout(2000);

                // The Default layout becomes active before a change made in the Layout tab is written
                editor['onDidChangeSetting'](
                    'test.setting',
                    'layoutValue',
                    SettingValueType.String,
                    false,
                    ConfigurationScope.WINDOW
                );
                configuration.layoutSettings = undefined;
                settingsTarget = ConfigurationTarget.USER_LOCAL;
                await timeout(2000);
                const afterSwitch = updates.slice(1);

                editor['onDidChangeSetting'](
                    'test.setting',
                    'userValue',
                    SettingValueType.String,
                    false,
                    ConfigurationScope.WINDOW
                );
                await timeout(2000);

                assert.deepStrictEqual(
                    { afterSwitch, updates },
                    {
                        afterSwitch: [],
                        updates: [
                            [
                                'test.setting',
                                'debugValue',
                                { resource: undefined, overrideIdentifiers: undefined },
                                ConfigurationTarget.LAYOUT,
                                {
                                    handleDirtyFile: 'save',
                                    layoutSettingsResource: URI.file('/layouts/debug/settings.json')
                                }
                            ],
                            [
                                'test.setting',
                                'userValue',
                                { resource: undefined, overrideIdentifiers: undefined },
                                ConfigurationTarget.USER_LOCAL,
                                { handleDirtyFile: 'save' }
                            ]
                        ]
                    }
                );
            }));
    });

    suite('isSettingsSearchUpToDate', () => {
        test('allows focus when search is idle and query matches rendered results', () => {
            assert.strictEqual(isSettingsSearchUpToDate(false, 'font', 'font'), true);
            assert.strictEqual(isSettingsSearchUpToDate(false, '', ''), true);
        });

        test('trims the current search value before comparing', () => {
            assert.strictEqual(isSettingsSearchUpToDate(false, 'font', '  font  '), true);
            assert.strictEqual(isSettingsSearchUpToDate(false, 'font', ' font size '), false);
        });

        test('blocks focus while a debounced search is pending', () => {
            assert.strictEqual(isSettingsSearchUpToDate(true, 'font', 'font'), false);
            assert.strictEqual(isSettingsSearchUpToDate(true, '', ''), false);
        });

        test('blocks focus when rendered results are stale', () => {
            assert.strictEqual(isSettingsSearchUpToDate(false, 'font', 'theme'), false);
            assert.strictEqual(isSettingsSearchUpToDate(false, 'font', ''), false);
            assert.strictEqual(isSettingsSearchUpToDate(false, undefined, ''), false);
        });

        test('uses Delayer.isTriggered() return value (regression #327360)', async () => {
            const delayer = store.add(new Delayer<void>(1000));

            assert.strictEqual(delayer.isTriggered(), false);
            assert.strictEqual(isSettingsSearchUpToDate(delayer.isTriggered(), 'font', 'font'), true);

            const pending = assert.rejects(delayer.trigger(() => {}));
            assert.strictEqual(delayer.isTriggered(), true);
            assert.strictEqual(isSettingsSearchUpToDate(delayer.isTriggered(), 'font', 'font'), false);

            delayer.cancel();
            await pending;
            assert.strictEqual(delayer.isTriggered(), false);
            assert.strictEqual(isSettingsSearchUpToDate(delayer.isTriggered(), 'font', 'font'), true);
        });
    });
});
