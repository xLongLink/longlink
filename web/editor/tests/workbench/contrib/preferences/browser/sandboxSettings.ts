/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { IStringDictionary } from '@vswork/core/common/collections.js';
import { PolicyCategory } from '@vswork/core/common/policy.js';
import { isStringArray } from '@vswork/core/common/types.js';
import { localize } from '@vswork/core/nls.js';
import { type IConfigurationPropertySchema } from '@vswork/platform/configuration/common/configurationRegistry.js';
import {
    COPILOT_SANDBOX_ALLOW_BYPASS_KEY,
    COPILOT_SANDBOX_ALLOW_DEV_TOOL_ACCESS_KEY,
    COPILOT_SANDBOX_ALLOW_LOCAL_NETWORK_KEY,
    COPILOT_SANDBOX_ALLOW_OUTBOUND_KEY,
    COPILOT_SANDBOX_AUTH_GH_KEY,
    COPILOT_SANDBOX_AUTH_GIT_KEY,
    COPILOT_SANDBOX_DENIED_PATHS_KEY,
    COPILOT_SANDBOX_ENABLED_KEY,
    COPILOT_SANDBOX_LSP_SERVERS_KEY,
    COPILOT_SANDBOX_MCP_SERVERS_KEY,
    COPILOT_SANDBOX_READONLY_PATHS_KEY,
    COPILOT_SANDBOX_READWRITE_PATHS_KEY
} from '@vswork/platform/policy/common/copilotManagedSettings.js';
import { SandboxSettingsResolutionHelper } from '@vswork/platform/sandbox/common/sandboxSettingsResolutionHelper.js';
import {
    AgentSandboxEnabledValue,
    AgentSandboxSettingId,
    IAgentSandboxUserConfiguredPaths
} from '@vswork/platform/sandbox/common/settings.js';
export const sandboxSettings: IStringDictionary<IConfigurationPropertySchema> = {
    [AgentSandboxSettingId.AgentSandboxProfilesEnabled]: {
        included: false,
        type: 'boolean',
        default: true,
        tags: ['experimental', 'chatPermissions'],
        markdownDescription: localize(
            'agentSandbox.profilesEnabled',
            'Whether to show sandbox profiles: the **Manage Sandbox Profiles** command and the Sandbox Profile column in Remote Environments in the Agents window. Remote environments keep applying a profile that is already assigned when this is turned off.'
        )
    },
    [AgentSandboxSettingId.AgentSandboxRepairEnabled]: {
        included: false,
        type: 'boolean',
        default: true,
        tags: ['experimental'],
        markdownDescription: localize(
            'agentSandbox.repairEnabled',
            "Whether the sandbox warning offers **Repair**, which installs missing sandbox dependencies on the session's agent host and then restarts it. Requires an agent host whose Copilot runtime can check sandbox requirements."
        )
    },
    [AgentSandboxSettingId.AgentSandboxEnabled]: {
        managedSettingsPresentation: (read) =>
            SandboxSettingsResolutionHelper.resolveEnabled(undefined, read(COPILOT_SANDBOX_ENABLED_KEY) === true),
        order: 10,
        keywords: ['Sandbox', 'sandboxing'],
        tags: ['chatPermissions'],
        markdownDescription: localize(
            'agentSandbox.enabledSetting2',
            "Controls whether agent mode uses sandboxing to restrict what tools can do. When enabled, tools like the terminal are run in a sandboxed environment to limit access to the system. The Local harness supports sandboxing on Linux and macOS only. The Copilot Agent Host harness uses the SDK runtime's sandbox, including on supported Windows hosts."
        ),
        type: 'string',
        enum: [AgentSandboxEnabledValue.Off, AgentSandboxEnabledValue.On],
        enumDescriptions: [
            localize('agentSandbox.enabledSetting.offDescription', 'Disable sandboxing for agent mode tools.'),
            localize('agentSandbox.enabledSetting.onDescription', 'Enable sandboxing for agent mode tools.')
        ],
        default: AgentSandboxEnabledValue.Off,
        restricted: true,
        policy: {
            name: 'ChatAgentSandboxEnabled',
            category: PolicyCategory.IntegratedTerminal,
            minimumVersion: '1.116',
            localization: {
                description: {
                    key: 'agentSandbox.enabledPolicy',
                    value: localize(
                        'agentSandbox.enabledPolicy',
                        'Deprecated. Controls whether the Local agent uses sandboxing to restrict what tools can do. In Copilot Agent Host, this legacy policy supplies an overridable sandbox default, not a mandatory requirement. Use the runtime-native sandbox.enabled managed setting to require sandboxing in Copilot Agent Host.'
                    )
                },
                enumDescriptions: [
                    {
                        key: 'agentSandbox.enabledSetting.offDescription',
                        value: localize(
                            'agentSandbox.enabledSetting.offDescription',
                            'Disable sandboxing for agent mode tools.'
                        )
                    },
                    {
                        key: 'agentSandbox.enabledSetting.onDescription',
                        value: localize(
                            'agentSandbox.enabledSetting.onDescription',
                            'Enable sandboxing for agent mode tools.'
                        )
                    }
                ]
            }
        }
    },
    [AgentSandboxSettingId.AgentSandboxAllowNetwork]: {
        managedSettingsPresentation: (read) =>
            SandboxSettingsResolutionHelper.resolveAllowAccess(
                undefined,
                read(COPILOT_SANDBOX_ALLOW_OUTBOUND_KEY) !== false
            ),
        order: 20,
        keywords: ['Sandbox', 'sandboxing'],
        tags: ['chatPermissions'],
        markdownDescription: localize(
            'agentSandbox.allowNetwork2',
            'Allow outbound network access in the sandbox (`allowOutbound` in the SDK). Configured allowed and denied network domains still restrict destinations. When disabled, outbound network access is blocked, including for the integrated browser.'
        ),
        type: 'boolean',
        default: true,
        restricted: true,
        policy: {
            name: 'ChatAgentSandboxAllowNetwork',
            category: PolicyCategory.IntegratedTerminal,
            minimumVersion: '1.127',
            localization: {
                description: {
                    key: 'agentSandbox.allowNetworkPolicy',
                    value: localize(
                        'agentSandbox.allowNetworkPolicy',
                        'Deprecated. Controls whether the Local agent sandbox allows outbound connections to all network domains while preserving file system restrictions. Use the sandbox.userPolicy.network.allowOutbound managed setting to enforce outbound network restrictions in Copilot Agent Host.'
                    )
                }
            }
        }
    },
    [AgentSandboxSettingId.AgentSandboxAllowLocalNetwork]: {
        managedSettingsPresentation: (read) =>
            SandboxSettingsResolutionHelper.resolveAllowAccess(
                undefined,
                read(COPILOT_SANDBOX_ALLOW_LOCAL_NETWORK_KEY) !== false
            ),
        order: 25,
        keywords: ['Sandbox', 'sandboxing'],
        tags: ['chatPermissions'],
        markdownDescription: localize(
            'agentSandbox.allowLocalNetwork',
            'Allow the sandboxed process to reach hosts on the local network. Windows needs this on when a proxy, host rules, or credential masking is used: it reaches the local listener over host loopback, and a sandboxed command will not launch without it. The local proxy checks destination addresses for direct connections. An upstream proxy resolves its own destinations.'
        ),
        type: 'boolean',
        default: true,
        restricted: true
    },
    [AgentSandboxSettingId.AgentSandboxAllowUnsandboxedCommands]: {
        managedSettingsPresentation: (read) => {
            const allowBypass = read(COPILOT_SANDBOX_ALLOW_BYPASS_KEY);
            return SandboxSettingsResolutionHelper.resolveAllowBypass(
                undefined,
                typeof allowBypass === 'boolean' ? allowBypass : undefined,
                read(COPILOT_SANDBOX_ENABLED_KEY) === true
            );
        },
        order: 30,
        keywords: ['Sandbox', 'sandboxing'],
        tags: ['chatPermissions'],
        markdownDescription: localize(
            'agentSandbox.allowUnsandboxedCommands2',
            'Controls whether agent mode terminal commands can run outside the sandbox after user confirmation when a sandboxed command fails or when sandbox restrictions would block the command.'
        ),
        type: 'boolean',
        default: true,
        restricted: true,
        policy: {
            name: 'ChatAgentSandboxAllowUnsandboxedCommands',
            category: PolicyCategory.IntegratedTerminal,
            minimumVersion: '1.116',
            localization: {
                description: {
                    key: 'agentSandbox.allowUnsandboxedCommandsPolicy',
                    value: localize(
                        'agentSandbox.allowUnsandboxedCommandsPolicy',
                        'Deprecated. Controls whether Local agent terminal commands can run outside the sandbox after user confirmation when sandbox restrictions would block the command. Use the sandbox.allowBypass managed setting to control sandbox bypass in Copilot Agent Host.'
                    )
                }
            }
        }
    },
    [AgentSandboxSettingId.AgentSandboxRetryWithAllowNetworkRequests]: {
        markdownDescription: localize(
            'agentSandbox.retryWithAllowNetworkRequests',
            'Controls whether agent mode terminal commands can retry in the sandbox with unrestricted network access after user confirmation. This applies only when {0} is enabled and preserves file system sandboxing while relaxing network restrictions for an approved command.',
            `\`#${AgentSandboxSettingId.AgentSandboxEnabled}#\``
        ),
        markdownDeprecationMessage: localize(
            'agentSandbox.retryWithAllowNetworkRequests.deprecated',
            'This setting will be deprecated soon. It does not apply to the Copilot Agent Host sandbox.'
        ),
        deprecationMessageShowInSettings: true,
        type: 'boolean',
        default: true,
        tags: ['preview', 'chatPermissions'],
        restricted: true
    },
    [AgentSandboxSettingId.AgentSandboxMcpServers]: {
        managedSettingsPresentation: (read) =>
            SandboxSettingsResolutionHelper.resolveSandboxServers(
                undefined,
                read(COPILOT_SANDBOX_MCP_SERVERS_KEY) === true
            ),
        order: 40,
        keywords: ['Sandbox', 'sandboxing'],
        tags: ['chatPermissions'],
        markdownDescription: localize(
            'agentSandbox.mcpServers',
            'Controls whether MCP servers run in the sandbox when sandboxing is enabled.'
        ),
        type: 'boolean',
        default: true,
        restricted: true
    },
    [AgentSandboxSettingId.AgentSandboxLspServers]: {
        managedSettingsPresentation: (read) =>
            SandboxSettingsResolutionHelper.resolveSandboxServers(
                undefined,
                read(COPILOT_SANDBOX_LSP_SERVERS_KEY) === true
            ),
        order: 50,
        keywords: ['Sandbox', 'sandboxing'],
        tags: ['chatPermissions'],
        markdownDescription: localize(
            'agentSandbox.lspServers',
            'Controls whether LSP servers run in the sandbox when sandboxing is enabled.'
        ),
        type: 'boolean',
        default: true,
        restricted: true
    },
    [AgentSandboxSettingId.AgentSandboxAuthenticateGit]: {
        managedSettingsPresentation: (read) =>
            SandboxSettingsResolutionHelper.resolveAllowAccess(undefined, read(COPILOT_SANDBOX_AUTH_GIT_KEY) !== false),
        order: 51,
        keywords: ['Sandbox', 'sandboxing'],
        tags: ['chatPermissions'],
        markdownDescription: localize(
            'agentSandbox.authenticateGit',
            'Use your credentials for HTTPS git operations inside the sandbox. Applies only to the Copilot Agent Host harness.'
        ),
        type: 'boolean',
        default: true,
        restricted: true
    },
    [AgentSandboxSettingId.AgentSandboxAuthenticateGh]: {
        managedSettingsPresentation: (read) =>
            SandboxSettingsResolutionHelper.resolveAllowAccess(undefined, read(COPILOT_SANDBOX_AUTH_GH_KEY) !== false),
        order: 52,
        keywords: ['Sandbox', 'sandboxing'],
        tags: ['chatPermissions'],
        markdownDescription: localize(
            'agentSandbox.authenticateGh',
            'Use your GitHub account for gh commands inside the sandbox. Applies only to the Copilot Agent Host harness.'
        ),
        type: 'boolean',
        default: true,
        restricted: true
    },
    [AgentSandboxSettingId.AgentSandboxCredentialEnvVars]: {
        order: 53,
        keywords: ['Sandbox', 'sandboxing'],
        tags: ['chatPermissions'],
        markdownDescription: localize(
            'agentSandbox.credentialEnvVars',
            'Mask the named environment variables inside the Copilot Agent Host sandbox. For each variable, list the HTTPS hosts that may receive its value in `injectHosts`. Enter variable names, not secret values.'
        ),
        type: ['object', 'null'],
        default: null,
        propertyNames: {
            description: localize(
                'agentSandbox.credentialEnvVars.name',
                'Name of an environment variable to mask, not its secret value.'
            ),
            examples: ['ENV_VAR_NAME']
        },
        additionalProperties: {
            type: 'object',
            properties: {
                injectHosts: {
                    type: 'array',
                    description: localize(
                        'agentSandbox.credentialEnvVars.injectHosts',
                        "HTTPS destination hosts where the sandbox may inject this environment variable's value. Host patterns are validated by the runtime."
                    ),
                    items: { type: 'string' }
                }
            },
            required: ['injectHosts'],
            additionalProperties: false
        },
        restricted: true
    },
    [AgentSandboxSettingId.AgentSandboxAllowDevToolAccess]: {
        managedSettingsPresentation: (read) =>
            SandboxSettingsResolutionHelper.resolveAllowAccess(
                undefined,
                read(COPILOT_SANDBOX_ALLOW_DEV_TOOL_ACCESS_KEY) !== false
            ),
        order: 60,
        keywords: ['Sandbox', 'sandboxing'],
        tags: ['chatPermissions'],
        markdownDescription: localize(
            'agentSandbox.allowDevToolAccess',
            'Grant read access to the tool directories found on PATH, in toolchain env vars (CARGO_HOME, GOROOT, and similar) and under your user profile, plus dev-tool config and caches (including registry tokens), and read-write to shared build caches.'
        ),
        type: 'boolean',
        default: true,
        restricted: true
    },
    [AgentSandboxSettingId.AgentSandboxUserConfiguredPaths]: {
        tags: ['chatPermissions'],
        managedSettingsPresentation: (read, localValue) => {
            const managed: IAgentSandboxUserConfiguredPaths = {};
            for (const [property, key] of [
                ['readwritePaths', COPILOT_SANDBOX_READWRITE_PATHS_KEY],
                ['readonlyPaths', COPILOT_SANDBOX_READONLY_PATHS_KEY],
                ['deniedPaths', COPILOT_SANDBOX_DENIED_PATHS_KEY]
            ] as const) {
                const value = read(key);
                if (value === undefined) {
                    continue;
                }
                let paths: unknown = value;
                if (typeof value === 'string') {
                    try {
                        paths = JSON.parse(value);
                    } catch {
                        console.warn(
                            'Failed to parse managed sandbox filesystem paths; ignoring the presentation override.'
                        );
                        return undefined;
                    }
                }
                if (!isStringArray(paths)) {
                    console.warn(
                        'Managed sandbox filesystem paths must be a string array; ignoring the presentation override.'
                    );
                    return undefined;
                }
                managed[property] = paths;
            }
            if (!Object.keys(managed).length) {
                return undefined;
            }
            const local: IAgentSandboxUserConfiguredPaths = {};
            if (localValue && typeof localValue === 'object') {
                for (const [property, paths] of Object.entries(localValue)) {
                    if (
                        (property === 'readwritePaths' || property === 'readonlyPaths' || property === 'deniedPaths') &&
                        isStringArray(paths)
                    ) {
                        local[property] = paths;
                    }
                }
            }
            const resolved = SandboxSettingsResolutionHelper.resolveFileSystemPaths(local, managed);
            return {
                readwritePaths: resolved.readwritePaths ?? [],
                readonlyPaths: resolved.readonlyPaths ?? [],
                deniedPaths: resolved.deniedPaths ?? []
            } satisfies Readonly<Record<string, readonly string[]>>;
        },
        order: 65,
        keywords: ['Sandbox', 'sandboxing'],
        markdownDescription: localize(
            'agentSandbox.userConfiguredPaths',
            'Customize file path permissions in the sandbox.'
        ),
        type: ['object'],
        properties: {
            readwritePaths: {
                type: 'array',
                description: localize(
                    'agentSandbox.userConfiguredPaths.readwritePaths',
                    'Read/Write: paths the Copilot Agent Host sandbox can read and write.'
                ),
                items: { type: 'string' },
                default: []
            },
            readonlyPaths: {
                type: 'array',
                description: localize(
                    'agentSandbox.userConfiguredPaths.readonlyPaths',
                    'Read-Only: paths the Copilot Agent Host sandbox can read but not write.'
                ),
                items: { type: 'string' },
                default: []
            },
            deniedPaths: {
                type: 'array',
                description: localize(
                    'agentSandbox.userConfiguredPaths.deniedPaths',
                    'Denied: paths the Copilot Agent Host sandbox cannot access.'
                ),
                items: { type: 'string' },
                default: []
            }
        },
        additionalProperties: false,
        default: { readwritePaths: [], readonlyPaths: [], deniedPaths: [] },
        restricted: true
    },
    ['chat.agent.sandbox.fileSystem.linux']: {
        order: 70,
        keywords: ['Sandbox', 'sandboxing'],
        markdownDeprecationMessage: localize(
            'agentSandbox.fileSystem.deprecated',
            'This setting will be deprecated soon. For the Copilot Agent Host sandbox, use {0} instead.',
            `\`#${AgentSandboxSettingId.AgentSandboxUserConfiguredPaths}#\``
        ),
        deprecationMessageShowInSettings: true,
        markdownDescription: localize(
            'agentSandbox.linuxFileSystemSetting',
            'Note: this setting is applicable only when {0} is enabled. Controls file system access in sandbox on Linux. Paths do not support glob patterns, only literal paths (ex: ./src/, ~/.ssh, .env). **bubblewrap** and **socat** should be installed for this setting to work.',
            `\`#${AgentSandboxSettingId.AgentSandboxEnabled}#\``
        ),
        type: 'object',
        properties: {
            denyRead: {
                type: 'array',
                description: localize(
                    'agentSandbox.linuxFileSystemSetting.denyRead',
                    'Array of paths to deny read access. Leave empty to allow reading all paths.'
                ),
                items: { type: 'string' },
                default: []
            },
            allowRead: {
                type: 'array',
                description: localize(
                    'agentSandbox.linuxFileSystemSetting.allowRead',
                    'Array of paths to re-allow read access within denied regions. Takes precedence over denyRead.'
                ),
                items: { type: 'string' },
                default: []
            },
            allowWrite: {
                type: 'array',
                description: localize(
                    'agentSandbox.linuxFileSystemSetting.allowWrite',
                    'Array of additional paths to allow write access. Leave empty to disallow writes outside the workspace folders, workspace storage folder, and sandbox temp directory.'
                ),
                items: { type: 'string' },
                default: []
            },
            denyWrite: {
                type: 'array',
                description: localize(
                    'agentSandbox.linuxFileSystemSetting.denyWrite',
                    'Array of paths to deny write access within allowed paths (takes precedence over allowWrite).'
                ),
                items: { type: 'string' },
                default: []
            }
        },
        default: { denyRead: [], allowRead: [], allowWrite: [], denyWrite: [] },
        tags: ['preview', 'chatPermissions'],
        restricted: true
    },
    ['chat.agent.sandbox.fileSystem.mac']: {
        order: 80,
        keywords: ['Sandbox', 'sandboxing'],
        markdownDeprecationMessage: localize(
            'agentSandbox.fileSystem.deprecated',
            'This setting will be deprecated soon. For the Copilot Agent Host sandbox, use {0} instead.',
            `\`#${AgentSandboxSettingId.AgentSandboxUserConfiguredPaths}#\``
        ),
        deprecationMessageShowInSettings: true,
        markdownDescription: localize(
            'agentSandbox.macFileSystemSetting',
            'Note: this setting is applicable only when {0} is enabled. Controls file system access in sandbox on macOS. Paths also support git-style glob patterns(ex: *.ts, ./src, ./src/**/*.ts, file?.txt).',
            `\`#${AgentSandboxSettingId.AgentSandboxEnabled}#\``
        ),
        type: 'object',
        properties: {
            denyRead: {
                type: 'array',
                description: localize(
                    'agentSandbox.macFileSystemSetting.denyRead',
                    'Array of paths to deny read access. Leave empty to allow reading all paths.'
                ),
                items: { type: 'string' },
                default: []
            },
            allowRead: {
                type: 'array',
                description: localize(
                    'agentSandbox.macFileSystemSetting.allowRead',
                    'Array of paths to re-allow read access within denied regions. Takes precedence over denyRead.'
                ),
                items: { type: 'string' },
                default: []
            },
            allowWrite: {
                type: 'array',
                description: localize(
                    'agentSandbox.macFileSystemSetting.allowWrite',
                    'Array of additional paths to allow write access. Leave empty to disallow writes outside the workspace folders, workspace storage folder, and sandbox temp directory.'
                ),
                items: { type: 'string' },
                default: []
            },
            denyWrite: {
                type: 'array',
                description: localize(
                    'agentSandbox.macFileSystemSetting.denyWrite',
                    'Array of paths to deny write access within allowed paths (takes precedence over allowWrite).'
                ),
                items: { type: 'string' },
                default: []
            }
        },
        default: { denyRead: [], allowRead: [], allowWrite: [], denyWrite: [] },
        tags: ['preview', 'chatPermissions'],
        restricted: true
    },
    ['chat.agent.sandbox.advanced.runtime']: {
        markdownDescription: localize(
            'agentSandbox.runtimeSetting',
            'Note: this setting is applicable only when {0} is enabled. Key/value pairs are passed through to the root of the sandbox runtime configuration.',
            `\`#${AgentSandboxSettingId.AgentSandboxEnabled}#\``
        ),
        markdownDeprecationMessage: localize(
            'agentSandbox.runtimeSetting.deprecated',
            'This setting will be deprecated soon. It does not apply to the Copilot Agent Host sandbox.'
        ),
        deprecationMessageShowInSettings: true,
        type: 'object',
        default: { enableWeakerNestedSandbox: false },
        additionalProperties: true,
        tags: ['preview', 'chatPermissions'],
        restricted: true
    }
};
