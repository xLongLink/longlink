/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { ManagedSettingsData } from '@/base/common/policy.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@web/tests/editor/core/common/utils.js';

import {
    COPILOT_ALLOW_MANAGED_HOOKS_ONLY_KEY,
    COPILOT_ALLOW_MANAGED_MCP_SERVERS_ONLY_KEY,
    COPILOT_AUTO_TIER_KEY,
    COPILOT_DISABLE_BYPASS_PERMISSIONS_MODE_KEY,
    COPILOT_ENABLED_PLUGINS_KEY,
    COPILOT_EXTRA_MARKETPLACES_KEY,
    COPILOT_MODEL_KEY,
    COPILOT_STRICT_PLUGIN_ONLY_CUSTOMIZATION_KEY,
    COPILOT_TOP_LEVEL_MODEL_KEY,
    managedModelValue,
    normalizeManagedSettings,
    pickManagedSettings
} from '@/platform/policy/common/copilotManagedSettings.js';

suite('normalizeManagedSettings', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    test('flattens scalar leaves to dot-paths', () => {
        const result = normalizeManagedSettings({ permissions: { disableBypassPermissionsMode: 'disable' } });
        assert.deepStrictEqual(result, { 'permissions.disableBypassPermissionsMode': 'disable' });
    });

    test('Auto tier variants resolve atomically without mixing managed sources', () => {
        const native = normalizeManagedSettings({ autoTier: { overridable: 'efficiency' } });
        const server = normalizeManagedSettings({ autoTier: 'intelligence' });
        const file = normalizeManagedSettings({ autoTier: { overridable: 'balance' } });
        assert.deepStrictEqual(
            {
                native,
                effective: pickManagedSettings(native, server, file).values,
                removed: pickManagedSettings(undefined, server, file).values
            },
            {
                native: { [COPILOT_AUTO_TIER_KEY]: '{"overridable":"efficiency"}' },
                effective: { [COPILOT_AUTO_TIER_KEY]: '{"overridable":"efficiency"}' },
                removed: { [COPILOT_AUTO_TIER_KEY]: '"intelligence"' }
            }
        );
    });

    test('JSON-stringifies structured keys (enabledPlugins)', () => {
        const plugins = { 'plugin@marketplace': false };
        const result = normalizeManagedSettings({ [COPILOT_ENABLED_PLUGINS_KEY]: plugins });
        assert.deepStrictEqual(result, { [COPILOT_ENABLED_PLUGINS_KEY]: JSON.stringify(plugins) });
    });

    test('normalizes customization lockdown controls', () => {
        assert.deepStrictEqual(
            normalizeManagedSettings({
                [COPILOT_STRICT_PLUGIN_ONLY_CUSTOMIZATION_KEY]: true,
                [COPILOT_ALLOW_MANAGED_MCP_SERVERS_ONLY_KEY]: true,
                [COPILOT_ALLOW_MANAGED_HOOKS_ONLY_KEY]: false
            }),
            {
                [COPILOT_STRICT_PLUGIN_ONLY_CUSTOMIZATION_KEY]: true,
                [COPILOT_ALLOW_MANAGED_MCP_SERVERS_ONLY_KEY]: true,
                [COPILOT_ALLOW_MANAGED_HOOKS_ONLY_KEY]: false
            }
        );
    });

    test('drops a non-boolean strictPluginOnlyCustomization value', () => {
        assert.deepStrictEqual(
            normalizeManagedSettings({ [COPILOT_STRICT_PLUGIN_ONLY_CUSTOMIZATION_KEY]: ['skills', 'unknown'] }),
            {}
        );
    });

    test('normalizes extraKnownMarketplaces from schema format to config dict', () => {
        const result = normalizeManagedSettings({
            [COPILOT_EXTRA_MARKETPLACES_KEY]: {
                a: { source: { source: 'github', repo: 'github/agent-skills' }, autoUpdate: true },
                b: { source: { source: 'git', url: 'https://example.com/repo.git', ref: 'v1' }, autoUpdate: false },
                c: { source: { source: 'github', repo: 'github/copilot-plugins' } }
            }
        });
        assert.deepStrictEqual(result, {
            [COPILOT_EXTRA_MARKETPLACES_KEY]:
                '{"a":"{\\"source\\":\\"github/agent-skills\\",\\"autoUpdate\\":true}","b":"{\\"source\\":\\"https://example.com/repo.git#v1\\",\\"autoUpdate\\":false}","c":"github/copilot-plugins"}'
        });
    });

    test('ignores non-boolean marketplace autoUpdate with warning', () => {
        const warnings: string[] = [];
        const result = normalizeManagedSettings(
            {
                [COPILOT_EXTRA_MARKETPLACES_KEY]: {
                    a: { source: { source: 'github', repo: 'github/agent-skills' }, autoUpdate: 'yes' }
                }
            },
            (msg) => warnings.push(msg)
        );
        assert.deepStrictEqual(result, { [COPILOT_EXTRA_MARKETPLACES_KEY]: '{"a":"github/agent-skills"}' });
        assert.deepStrictEqual(warnings, [
            'Ignoring invalid autoUpdate for extraKnownMarketplaces entry "a": expected boolean'
        ]);
    });

    test('drops malformed marketplace entries with warning', () => {
        const warnings: string[] = [];
        const result = normalizeManagedSettings(
            {
                [COPILOT_EXTRA_MARKETPLACES_KEY]: {
                    good: { source: { source: 'github', repo: 'a/b' } },
                    bad: {} as Record<string, unknown>
                }
            },
            (msg) => warnings.push(msg)
        );
        assert.deepStrictEqual(result, { [COPILOT_EXTRA_MARKETPLACES_KEY]: '{"good":"a/b"}' });
        assert.strictEqual(warnings.length, 1);
    });

    test('handles mixed scalar and structured keys', () => {
        const result = normalizeManagedSettings({
            permissions: { disableBypassPermissionsMode: 'disable' },
            strictKnownMarketplaces: ['github/foo'],
            [COPILOT_ENABLED_PLUGINS_KEY]: { plugin: true }
        });
        assert.deepStrictEqual(result, {
            'permissions.disableBypassPermissionsMode': 'disable',
            strictKnownMarketplaces: '["github/foo"]',
            [COPILOT_ENABLED_PLUGINS_KEY]: '{"plugin":true}'
        });
    });

    test('flattens the model setting nested under permissions', () => {
        // The server/file managed-settings schema carries `model` under `permissions`
        // (alongside disableBypassPermissionsMode); it must flatten to `permissions.model`,
        // which is the key the ChatDefaultModel policy value callback reads.
        const result = normalizeManagedSettings({ permissions: { model: 'auto' } });
        assert.deepStrictEqual(result, { 'permissions.model': 'auto' });
        assert.strictEqual(COPILOT_MODEL_KEY, 'permissions.model');
        assert.strictEqual(managedModelValue()({ managedSettings: result }), 'auto');
    });

    test('carries the top-level model setting as the `model` bag key', () => {
        const result = normalizeManagedSettings({ model: 'auto' });
        assert.deepStrictEqual(result, { model: 'auto' });
        assert.strictEqual(COPILOT_TOP_LEVEL_MODEL_KEY, 'model');
        assert.strictEqual(managedModelValue()({ managedSettings: result }), 'auto');
    });

    test('keeps top-level and legacy model keys distinct, with the top-level value winning', () => {
        const result = normalizeManagedSettings({ model: 'opus', permissions: { model: 'gemini' } });
        assert.deepStrictEqual(result, { model: 'opus', 'permissions.model': 'gemini' });
        assert.strictEqual(managedModelValue()({ managedSettings: result }), 'opus');
    });

    test('handles empty object', () => {
        assert.deepStrictEqual(normalizeManagedSettings({}), {});
    });

    test('retains permission-key presence through serialization without treating an empty block as configured', () => {
        const documents = [
            { permissions: {} },
            { permissions: { future: {} } },
            { permissions: { future: null } },
            { permissions: { limitTo: [] } },
            { permissions: { disableAssistedPermissionsMode: false } }
        ];
        assert.deepStrictEqual(
            documents.map(
                (document) => JSON.parse(JSON.stringify(normalizeManagedSettings(document))) as ManagedSettingsData
            ),
            [
                {},
                { 'permissions.future': '{}' },
                { 'permissions.future': 'null' },
                { 'permissions.limitTo': '[]' },
                { 'permissions.disableAssistedPermissionsMode': false }
            ]
        );
    });

    test('retains empty and future-only telemetry block presence through JSON serialization', () => {
        const documents = [{ telemetry: {} }, { telemetry: { capture: {} } }, { telemetry: { future: ['value'] } }];
        assert.deepStrictEqual(
            documents.map(
                (document) => JSON.parse(JSON.stringify(normalizeManagedSettings(document))) as ManagedSettingsData
            ),
            [{ telemetry: '{}' }, { telemetry: '{}' }, { telemetry: '{}' }]
        );
    });

    test('does not interpret malformed or inherited telemetry values as a block anchor', () => {
        const documents = [
            {},
            { telemetry: null },
            { telemetry: false },
            { telemetry: '{}' },
            { telemetry: [] },
            Object.create({ telemetry: {} }) as Record<string, unknown>
        ];
        assert.deepStrictEqual(
            documents.map((document) => normalizeManagedSettings(document)),
            documents.map(() => ({}))
        );
    });

    test('drops a structured key whose value is not an object', () => {
        const result = normalizeManagedSettings({ [COPILOT_ENABLED_PLUGINS_KEY]: 'already-a-string' });
        assert.deepStrictEqual(result, {});
    });
});
