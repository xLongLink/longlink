/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { IJSONSchema } from '@vswork/core/common/jsonSchema.js';
import { IDisposable } from '@vswork/core/common/lifecycle.js';
import Severity from '@vswork/core/common/severity.js';
import * as nls from '@vswork/core/nls.js';
import { ExtensionKind } from '@vswork/platform/environment/common/environment.js';
import { EXTENSION_IDENTIFIER_PATTERN } from '@vswork/platform/extensionManagement/common/extensionManagement.js';
import {
    IActivationEventsGenerator,
    ImplicitActivationEvents
} from '@vswork/platform/extensionManagement/common/implicitActivationEvents.js';
import {
    EXTENSION_CATEGORIES,
    ExtensionIdentifierSet,
    IExtensionDescription
} from '@vswork/platform/extensions/common/extensions.js';
import { allApiProposals } from '@vswork/platform/extensions/common/extensionsApiProposals.js';
import { Extensions, IJSONContributionRegistry } from '@vswork/platform/jsonschemas/common/jsonContributionRegistry.js';
import { productSchemaId } from '@vswork/platform/product/common/productService.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';

import { IMessage } from '@/vs/workbench/services/extensions/common/extensions.js';

const schemaRegistry = Registry.as<IJSONContributionRegistry>(Extensions.JSONContribution);

export class ExtensionMessageCollector {
    private readonly _messageHandler: (msg: IMessage) => void;
    private readonly _extension: IExtensionDescription;
    private readonly _extensionPointId: string;

    constructor(messageHandler: (msg: IMessage) => void, extension: IExtensionDescription, extensionPointId: string) {
        this._messageHandler = messageHandler;
        this._extension = extension;
        this._extensionPointId = extensionPointId;
    }

    private _msg(type: Severity, message: string): void {
        this._messageHandler({
            type: type,
            message: message,
            extensionId: this._extension.identifier,
            extensionPointId: this._extensionPointId
        });
    }

    public error(message: string): void {
        this._msg(Severity.Error, message);
    }

    public warn(message: string): void {
        this._msg(Severity.Warning, message);
    }

    public info(message: string): void {
        this._msg(Severity.Info, message);
    }
}

export interface IExtensionPointUser<T> {
    description: IExtensionDescription;
    value: T;
    collector: ExtensionMessageCollector;
}

export type IExtensionPointHandler<T> = (
    extensions: readonly IExtensionPointUser<T>[],
    delta: ExtensionPointUserDelta<T>
) => void;

export interface IExtensionPoint<T> {
    readonly name: string;
    setHandler(handler: IExtensionPointHandler<T>): IDisposable;
    readonly defaultExtensionKind: ExtensionKind[] | undefined;
    readonly canHandleResolver?: boolean;
}

export class ExtensionPointUserDelta<T> {
    private static _toSet<T>(arr: readonly IExtensionPointUser<T>[]): ExtensionIdentifierSet {
        const result = new ExtensionIdentifierSet();
        for (let i = 0, len = arr.length; i < len; i++) {
            result.add(arr[i].description.identifier);
        }
        return result;
    }

    public static compute<T>(
        previous: readonly IExtensionPointUser<T>[] | null,
        current: readonly IExtensionPointUser<T>[]
    ): ExtensionPointUserDelta<T> {
        if (!previous || !previous.length) {
            return new ExtensionPointUserDelta<T>(current, []);
        }
        if (!current || !current.length) {
            return new ExtensionPointUserDelta<T>([], previous);
        }

        const previousSet = this._toSet(previous);
        const currentSet = this._toSet(current);

        const added = current.filter((user) => !previousSet.has(user.description.identifier));
        const removed = previous.filter((user) => !currentSet.has(user.description.identifier));

        return new ExtensionPointUserDelta<T>(added, removed);
    }

    constructor(
        public readonly added: readonly IExtensionPointUser<T>[],
        public readonly removed: readonly IExtensionPointUser<T>[]
    ) {}
}

export class ExtensionPoint<T> implements IExtensionPoint<T> {
    public readonly name: string;
    public readonly defaultExtensionKind: ExtensionKind[] | undefined;
    public readonly canHandleResolver?: boolean;

    private _handler: IExtensionPointHandler<T> | null;
    private _users: IExtensionPointUser<T>[] | null;
    private _delta: ExtensionPointUserDelta<T> | null;

    constructor(name: string, defaultExtensionKind: ExtensionKind[] | undefined, canHandleResolver?: boolean) {
        this.name = name;
        this.defaultExtensionKind = defaultExtensionKind;
        this.canHandleResolver = canHandleResolver;
        this._handler = null;
        this._users = null;
        this._delta = null;
    }

    setHandler(handler: IExtensionPointHandler<T>): IDisposable {
        if (this._handler !== null) {
            throw new Error('Handler already set!');
        }
        this._handler = handler;
        this._handle();

        return {
            dispose: () => {
                this._handler = null;
            }
        };
    }

    acceptUsers(users: IExtensionPointUser<T>[]): void {
        this._delta = ExtensionPointUserDelta.compute(this._users, users);
        this._users = users;
        this._handle();
    }

    private _handle(): void {
        if (this._handler === null || this._users === null || this._delta === null) {
            return;
        }

        try {
            this._handler(this._users, this._delta);
        } catch (err) {
            onUnexpectedError(err);
        }
    }
}

const extensionKindSchema: IJSONSchema = {
    type: 'string',
    enum: ['ui', 'workspace'],
    enumDescriptions: [
        nls.localize(
            'ui',
            'UI extension kind. In a remote window, such extensions are enabled only when available on the local machine.'
        ),
        nls.localize(
            'workspace',
            'Workspace extension kind. In a remote window, such extensions are enabled only when available on the remote.'
        )
    ]
};

const schemaId = 'vscode://schemas/vscode-extensions';
export const schema: IJSONSchema = {
    properties: {
        engines: {
            type: 'object',
            description: nls.localize('vscode.extension.engines', 'Engine compatibility.'),
            properties: {
                vscode: {
                    type: 'string',
                    description: nls.localize(
                        'vscode.extension.engines.vscode',
                        'For VS Code extensions, specifies the VS Code version that the extension is compatible with. Cannot be *. For example: ^1.105.0 indicates compatibility with a minimum VS Code version of 1.105.0.'
                    ),
                    default: '^1.105.0'
                }
            }
        },
        publisher: {
            description: nls.localize('vscode.extension.publisher', 'The publisher of the VS Code extension.'),
            type: 'string'
        },
        displayName: {
            description: nls.localize(
                'vscode.extension.displayName',
                'The display name for the extension used in the VS Code gallery.'
            ),
            type: 'string'
        },
        categories: {
            description: nls.localize(
                'vscode.extension.categories',
                'The categories used by the VS Code gallery to categorize the extension.'
            ),
            type: 'array',
            uniqueItems: true,
            items: {
                oneOf: [
                    { type: 'string', enum: EXTENSION_CATEGORIES },
                    {
                        type: 'string',
                        const: 'Languages',
                        deprecationMessage: nls.localize(
                            'vscode.extension.category.languages.deprecated',
                            "Use 'Programming  Languages' instead"
                        )
                    }
                ]
            }
        },
        galleryBanner: {
            type: 'object',
            description: nls.localize('vscode.extension.galleryBanner', 'Banner used in the VS Code marketplace.'),
            properties: {
                color: {
                    description: nls.localize(
                        'vscode.extension.galleryBanner.color',
                        'The banner color on the VS Code marketplace page header.'
                    ),
                    type: 'string'
                },
                theme: {
                    description: nls.localize(
                        'vscode.extension.galleryBanner.theme',
                        'The color theme for the font used in the banner.'
                    ),
                    type: 'string',
                    enum: ['dark', 'light']
                }
            }
        },
        contributes: {
            description: nls.localize(
                'vscode.extension.contributes',
                'All contributions of the VS Code extension represented by this package.'
            ),
            type: 'object',
            properties: {
                // extensions will fill in
            },
            default: {}
        },
        preview: {
            type: 'boolean',
            description: nls.localize(
                'vscode.extension.preview',
                'Sets the extension to be flagged as a Preview in the Marketplace.'
            )
        },
        enableProposedApi: {
            type: 'boolean',
            deprecationMessage: nls.localize(
                'vscode.extension.enableProposedApi.deprecated',
                'Use `enabledApiProposals` instead.'
            )
        },
        enabledApiProposals: {
            markdownDescription: nls.localize(
                'vscode.extension.enabledApiProposals',
                'Enable API proposals to try them out. Only valid **during development**. Extensions **cannot be published** with this property. For more details visit: https://code.visualstudio.com/api/advanced-topics/using-proposed-api'
            ),
            type: 'array',
            uniqueItems: true,
            items: {
                type: 'string',
                enum: Object.keys(allApiProposals).map((proposalName) => proposalName),
                markdownEnumDescriptions: Object.values(allApiProposals).map((value) => value.proposal)
            }
        },
        api: {
            markdownDescription: nls.localize(
                'vscode.extension.api',
                'Describe the API provided by this extension. For more details visit: https://code.visualstudio.com/api/advanced-topics/remote-extensions#handling-dependencies-with-remote-extensions'
            ),
            type: 'string',
            enum: ['none'],
            enumDescriptions: [
                nls.localize(
                    'vscode.extension.api.none',
                    'Give up entirely the ability to export any APIs. This allows other extensions that depend on this extension to run in a separate extension host process or in a remote machine.'
                )
            ]
        },
        activationEvents: {
            description: nls.localize(
                'vscode.extension.activationEvents',
                'Activation events for the VS Code extension.'
            ),
            type: 'array',
            items: {
                type: 'string'
            }
        },
        badges: {
            type: 'array',
            description: nls.localize(
                'vscode.extension.badges',
                "Array of badges to display in the sidebar of the Marketplace's extension page."
            ),
            items: {
                type: 'object',
                required: ['url', 'href', 'description'],
                properties: {
                    url: {
                        type: 'string',
                        description: nls.localize('vscode.extension.badges.url', 'Badge image URL.')
                    },
                    href: { type: 'string', description: nls.localize('vscode.extension.badges.href', 'Badge link.') },
                    description: {
                        type: 'string',
                        description: nls.localize('vscode.extension.badges.description', 'Badge description.')
                    }
                }
            }
        },
        markdown: {
            type: 'string',
            description: nls.localize(
                'vscode.extension.markdown',
                'Controls the Markdown rendering engine used in the Marketplace. Either github (default) or standard.'
            ),
            enum: ['github', 'standard'],
            default: 'github'
        },
        qna: {
            default: 'marketplace',
            description: nls.localize(
                'vscode.extension.qna',
                'Controls the Q&A link in the Marketplace. Set to marketplace to enable the default Marketplace Q & A site. Set to a string to provide the URL of a custom Q & A site. Set to false to disable Q & A altogether.'
            ),
            anyOf: [{ type: ['string', 'boolean'], enum: ['marketplace', false] }, { type: 'string' }]
        },
        extensionDependencies: {
            description: nls.localize(
                'vscode.extension.extensionDependencies',
                'Dependencies to other extensions. The identifier of an extension is always ${publisher}.${name}. For example: vscode.csharp.'
            ),
            type: 'array',
            uniqueItems: true,
            items: { type: 'string', pattern: EXTENSION_IDENTIFIER_PATTERN }
        },
        extensionAffinity: {
            description: nls.localize(
                'vscode.extension.extensionAffinity',
                'Extensions that this extension should be colocated with in the same extension host process if possible. The identifier of an extension is always ${publisher}.${name}. For example: vscode.git.'
            ),
            type: 'array',
            uniqueItems: true,
            items: { type: 'string', pattern: EXTENSION_IDENTIFIER_PATTERN }
        },
        extensionPack: {
            description: nls.localize(
                'vscode.extension.contributes.extensionPack',
                'A set of extensions that can be installed together. The identifier of an extension is always ${publisher}.${name}. For example: vscode.csharp.'
            ),
            type: 'array',
            uniqueItems: true,
            items: { type: 'string', pattern: EXTENSION_IDENTIFIER_PATTERN }
        },
        extensionKind: {
            description: nls.localize(
                'extensionKind',
                'Define the kind of an extension. `ui` extensions are installed and run on the local machine while `workspace` extensions run on the remote.'
            ),
            type: 'array',
            items: extensionKindSchema,
            default: ['workspace']
        },
        capabilities: {
            description: nls.localize(
                'vscode.extension.capabilities',
                'Declare the set of supported capabilities by the extension.'
            ),
            type: 'object',
            properties: {
                virtualWorkspaces: {
                    description: nls.localize(
                        'vscode.extension.capabilities.virtualWorkspaces',
                        'Declares whether the extension should be enabled in virtual workspaces. A virtual workspace is a workspace which is not backed by any on-disk resources. When false, this extension will be automatically disabled in virtual workspaces. Default is true.'
                    ),
                    type: ['boolean', 'object'],
                    default: Object.getOwnPropertyDescriptor(Boolean.prototype, 'valueOf')
                        ?.value as typeof Boolean.prototype.valueOf,
                    properties: {
                        supported: {
                            markdownDescription: nls.localize(
                                'vscode.extension.capabilities.virtualWorkspaces.supported',
                                'Declares the level of support for virtual workspaces by the extension.'
                            ),
                            type: ['string', 'boolean'],
                            enum: ['limited', true, false],
                            enumDescriptions: [
                                nls.localize(
                                    'vscode.extension.capabilities.virtualWorkspaces.supported.limited',
                                    'The extension will be enabled in virtual workspaces with some functionality disabled.'
                                ),
                                nls.localize(
                                    'vscode.extension.capabilities.virtualWorkspaces.supported.true',
                                    'The extension will be enabled in virtual workspaces with all functionality enabled.'
                                ),
                                nls.localize(
                                    'vscode.extension.capabilities.virtualWorkspaces.supported.false',
                                    'The extension will not be enabled in virtual workspaces.'
                                )
                            ]
                        },
                        description: {
                            type: 'string',
                            markdownDescription: nls.localize(
                                'vscode.extension.capabilities.virtualWorkspaces.description',
                                'A description of how virtual workspaces affects the extensions behavior and why it is needed. This only applies when `supported` is not `true`.'
                            )
                        }
                    }
                },
                untrustedWorkspaces: {
                    description: nls.localize(
                        'vscode.extension.capabilities.untrustedWorkspaces',
                        'Declares how the extension should be handled in untrusted workspaces.'
                    ),
                    type: 'object',
                    required: ['supported'],
                    properties: {
                        supported: {
                            markdownDescription: nls.localize(
                                'vscode.extension.capabilities.untrustedWorkspaces.supported',
                                'Declares the level of support for untrusted workspaces by the extension.'
                            ),
                            type: ['string', 'boolean'],
                            enum: ['limited', true, false],
                            enumDescriptions: [
                                nls.localize(
                                    'vscode.extension.capabilities.untrustedWorkspaces.supported.limited',
                                    'The extension will be enabled in untrusted workspaces with some functionality disabled.'
                                ),
                                nls.localize(
                                    'vscode.extension.capabilities.untrustedWorkspaces.supported.true',
                                    'The extension will be enabled in untrusted workspaces with all functionality enabled.'
                                ),
                                nls.localize(
                                    'vscode.extension.capabilities.untrustedWorkspaces.supported.false',
                                    'The extension will not be enabled in untrusted workspaces.'
                                )
                            ]
                        },
                        restrictedConfigurations: {
                            description: nls.localize(
                                'vscode.extension.capabilities.untrustedWorkspaces.restrictedConfigurations',
                                'A list of configuration keys contributed by the extension that should not use workspace values in untrusted workspaces.'
                            ),
                            type: 'array',
                            items: { type: 'string' }
                        },
                        description: {
                            type: 'string',
                            markdownDescription: nls.localize(
                                'vscode.extension.capabilities.untrustedWorkspaces.description',
                                'A description of how workspace trust affects the extensions behavior and why it is needed. This only applies when `supported` is not `true`.'
                            )
                        }
                    }
                }
            }
        },
        sponsor: {
            description: nls.localize(
                'vscode.extension.contributes.sponsor',
                'Specify the location from where users can sponsor your extension.'
            ),
            type: 'object',
            properties: {
                url: {
                    description: nls.localize(
                        'vscode.extension.contributes.sponsor.url',
                        'URL from where users can sponsor your extension. It must be a valid URL with a HTTP or HTTPS protocol. Example value: https://github.com/sponsors/nvaccess'
                    ),
                    type: 'string'
                }
            }
        },
        scripts: {
            type: 'object',
            properties: {
                'vscode:prepublish': {
                    description: nls.localize(
                        'vscode.extension.scripts.prepublish',
                        'Script executed before the package is published as a VS Code extension.'
                    ),
                    type: 'string'
                },
                'vscode:uninstall': {
                    description: nls.localize(
                        'vscode.extension.scripts.uninstall',
                        'Uninstall hook for VS Code extension. Script that gets executed when the extension is completely uninstalled from VS Code which is when VS Code is restarted (shutdown and start) after the extension is uninstalled. Only Node scripts are supported.'
                    ),
                    type: 'string'
                }
            }
        },
        icon: {
            type: 'string',
            description: nls.localize('vscode.extension.icon', 'The path to a 128x128 pixel icon.')
        },
        l10n: {
            type: 'string',
            description: nls.localize(
                {
                    key: 'vscode.extension.l10n',
                    comment: ['{Locked="bundle.l10n._locale_.json"}', '{Locked="vscode.l10n API"}']
                },
                'The relative path to a folder containing localization (bundle.l10n.*.json) files. Must be specified if you are using the vscode.l10n API.'
            )
        },
        pricing: {
            type: 'string',
            markdownDescription: nls.localize(
                'vscode.extension.pricing',
                'The pricing information for the extension. Can be Free (default) or Trial. For more details visit: https://code.visualstudio.com/api/working-with-extensions/publishing-extension#extension-pricing-label'
            ),
            enum: ['Free', 'Trial'],
            default: 'Free'
        }
    }
};

export type removeArray<T> = T extends Array<infer X> ? X : T;

export interface IExtensionPointDescriptor<T> {
    extensionPoint: string;
    deps?: IExtensionPoint<unknown>[];
    jsonSchema: IJSONSchema;
    defaultExtensionKind?: ExtensionKind[];
    canHandleResolver?: boolean;
    /**
     * A function which runs before the extension point has been validated and which
     * should collect automatic activation events from the contribution.
     */
    activationEventsGenerator?: IActivationEventsGenerator<removeArray<T>>;
}

export class ExtensionsRegistryImpl {
    private readonly _extensionPoints = new Map<string, ExtensionPoint<unknown>>();

    public registerExtensionPoint<T>(desc: IExtensionPointDescriptor<T>): IExtensionPoint<T> {
        if (this._extensionPoints.has(desc.extensionPoint)) {
            throw new Error('Duplicate extension point: ' + desc.extensionPoint);
        }
        const result = new ExtensionPoint<T>(desc.extensionPoint, desc.defaultExtensionKind, desc.canHandleResolver);
        this._extensionPoints.set(desc.extensionPoint, result as ExtensionPoint<unknown>);
        if (desc.activationEventsGenerator) {
            ImplicitActivationEvents.register(desc.extensionPoint, desc.activationEventsGenerator);
        }

        schema.properties!.contributes.properties![desc.extensionPoint] = desc.jsonSchema;
        schemaRegistry.registerSchema(schemaId, schema);

        return result;
    }

    public getExtensionPoints(): ExtensionPoint<unknown>[] {
        return Array.from(this._extensionPoints.values());
    }
}

const PRExtensions = { ExtensionsRegistry: 'ExtensionsRegistry' };
Registry.add(PRExtensions.ExtensionsRegistry, new ExtensionsRegistryImpl());
export const ExtensionsRegistry: ExtensionsRegistryImpl = Registry.as(PRExtensions.ExtensionsRegistry);

schemaRegistry.registerSchema(schemaId, schema);

schemaRegistry.registerSchema(productSchemaId, {
    properties: {
        extensionEnabledApiProposals: {
            description: nls.localize(
                'product.extensionEnabledApiProposals',
                'API proposals that the respective extensions can freely use.'
            ),
            type: 'object',
            properties: {},
            additionalProperties: {
                anyOf: [
                    {
                        type: 'array',
                        uniqueItems: true,
                        items: {
                            type: 'string',
                            enum: Object.keys(allApiProposals),
                            markdownEnumDescriptions: Object.values(allApiProposals).map((value) => value.proposal)
                        }
                    }
                ]
            }
        }
    }
});
