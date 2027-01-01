/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { hash } from '@/vs/base/common/hash.js';
import { getCodiconAriaLabel } from '@/vs/base/common/iconLabels.js';
import { Iterable } from '@/vs/base/common/iterator.js';
import { IJSONSchema, TypeFromJsonSchema } from '@/vs/base/common/jsonSchema.js';
import { DisposableStore } from '@/vs/base/common/lifecycle.js';
import { localize } from '@/vs/nls.js';
import { isAccessibilityInformation } from '@/vs/platform/accessibility/common/accessibility.js';
import { ExtensionIdentifier } from '@/vs/platform/extensions/common/extensions.js';
import { isProposedApiEnabled } from '@/vs/workbench/services/extensions/common/extensions.js';
import { ExtensionsRegistry } from '@/vs/workbench/services/extensions/common/extensionsRegistry.js';
import { IStatusbarService, StatusbarAlignment } from '@/vs/workbench/services/statusbar/browser/statusbar.js';

type IUserFriendlyStatusItemEntry = TypeFromJsonSchema<typeof statusBarItemSchema>;

function isUserFriendlyStatusItemEntry(candidate: unknown): candidate is IUserFriendlyStatusItemEntry {
    const obj = candidate as IUserFriendlyStatusItemEntry;
    return (
        typeof obj.id === 'string' &&
        obj.id.length > 0 &&
        typeof obj.name === 'string' &&
        typeof obj.text === 'string' &&
        (obj.alignment === 'left' || obj.alignment === 'right') &&
        (obj.command === undefined || typeof obj.command === 'string') &&
        (obj.tooltip === undefined || typeof obj.tooltip === 'string') &&
        (obj.priority === undefined || typeof obj.priority === 'number') &&
        (obj.accessibilityInformation === undefined || isAccessibilityInformation(obj.accessibilityInformation))
    );
}

const statusBarItemSchema = {
    type: 'object',
    required: ['id', 'text', 'alignment', 'name'],
    properties: {
        id: {
            type: 'string',
            markdownDescription: localize(
                'id',
                'The identifier of the status bar entry. Must be unique within the extension. The same value must be used when calling the `vscode.window.createStatusBarItem(id, ...)`-API'
            )
        },
        name: {
            type: 'string',
            description: localize(
                'name',
                "The name of the entry, like 'Python Language Indicator', 'Git Status' etc. Try to keep the length of the name short, yet descriptive enough that users can understand what the status bar item is about."
            )
        },
        text: {
            type: 'string',
            description: localize(
                'text',
                "The text to show for the entry. You can embed icons in the text by leveraging the `$(<name>)`-syntax, like 'Hello {0}!'",
                '$(globe)'
            )
        },
        tooltip: { type: 'string', description: localize('tooltip', 'The tooltip text for the entry.') },
        command: {
            type: 'string',
            description: localize('command', 'The command to execute when the status bar entry is clicked.')
        },
        alignment: {
            type: 'string',
            enum: ['left', 'right'],
            description: localize('alignment', 'The alignment of the status bar entry.')
        },
        priority: {
            type: 'number',
            description: localize(
                'priority',
                'The priority of the status bar entry. Higher value means the item should be shown more to the left.'
            )
        },
        accessibilityInformation: {
            type: 'object',
            description: localize(
                'accessibilityInformation',
                'Defines the role and aria label to be used when the status bar entry is focused.'
            ),
            required: ['label'],
            properties: {
                role: {
                    type: 'string',
                    description: localize(
                        'accessibilityInformation.role',
                        'The role of the status bar entry which defines how a screen reader interacts with it. More about aria roles can be found here https://w3c.github.io/aria/#widget_roles'
                    )
                },
                label: {
                    type: 'string',
                    description: localize(
                        'accessibilityInformation.label',
                        "The aria label of the status bar entry. Defaults to the entry's text."
                    )
                }
            }
        }
    }
} as const satisfies IJSONSchema;

const statusBarItemsSchema: IJSONSchema = {
    description: localize('vscode.extension.contributes.statusBarItems', 'Contributes items to the status bar.'),
    oneOf: [statusBarItemSchema, { type: 'array', items: statusBarItemSchema }]
};

const statusBarItemsExtensionPoint = ExtensionsRegistry.registerExtensionPoint<
    IUserFriendlyStatusItemEntry | IUserFriendlyStatusItemEntry[]
>({ extensionPoint: 'statusBarItems', jsonSchema: statusBarItemsSchema });

export class StatusBarItemsExtensionPoint {
    constructor(@IStatusbarService statusbarService: IStatusbarService) {
        const contributions = new DisposableStore();

        statusBarItemsExtensionPoint.setHandler((extensions) => {
            contributions.clear();

            for (const entry of extensions) {
                if (!isProposedApiEnabled(entry.description, 'contribStatusBarItems')) {
                    entry.collector.error(`The ${statusBarItemsExtensionPoint.name} is proposed API`);
                    continue;
                }

                const { value, collector } = entry;

                for (const candidate of Iterable.wrap(value)) {
                    if (!isUserFriendlyStatusItemEntry(candidate)) {
                        collector.error(localize('invalid', 'Invalid status bar item contribution.'));
                        continue;
                    }

                    const extensionId = ExtensionIdentifier.toKey(entry.description.identifier);
                    const { name, text, tooltip, command, accessibilityInformation } = candidate;
                    const ariaLabel = accessibilityInformation?.label ??
                        (getCodiconAriaLabel(text) + (tooltip === undefined ? '' : `, ${tooltip}`));
                    contributions.add(
                        statusbarService.addEntry(
                            {
                                name,
                                text,
                                tooltip,
                                command: command ? { id: command, title: name } : undefined,
                                ariaLabel,
                                role: accessibilityInformation?.role,
                                extensionId
                            },
                            `${extensionId}.${candidate.id}`,
                            candidate.alignment === 'left' ? StatusbarAlignment.LEFT : StatusbarAlignment.RIGHT,
                            { primary: candidate.priority ?? 0, secondary: hash(extensionId) }
                        )
                    );
                }
            }
        });
    }
}
