/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { MarkdownString } from '@vswork/core/common/htmlContent.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import * as resources from '@vswork/core/common/resources.js';
import { isString } from '@vswork/core/common/types.js';
import * as nls from '@vswork/core/nls.js';
import { IExtensionManifest } from '@vswork/platform/extensions/common/extensions.js';
import { SyncDescriptor } from '@vswork/platform/instantiation/common/descriptors.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';

import {
    Extensions,
    IExtensionFeaturesRegistry,
    IExtensionFeatureTableRenderer,
    IRenderedData,
    IRowData,
    ITableData
} from '@/vs/workbench/services/extensionManagement/common/extensionFeatures.js';
import { ExtensionsRegistry } from '@/vs/workbench/services/extensions/common/extensionsRegistry.js';

interface IJSONValidationExtensionPoint {
    fileMatch: string | string[];
    url: string;
}

interface IJSONValidationRegistryExtensionPoint {
    url: string;
}

const configurationExtPoint = ExtensionsRegistry.registerExtensionPoint<IJSONValidationExtensionPoint[]>({
    extensionPoint: 'jsonValidation',
    defaultExtensionKind: ['workspace', 'web'],
    jsonSchema: {
        description: nls.localize('contributes.jsonValidation', 'Contributes json schema configuration.'),
        type: 'array',
        items: {
            type: 'object',
            properties: {
                fileMatch: {
                    type: ['string', 'array'],
                    description: nls.localize(
                        'contributes.jsonValidation.fileMatch',
                        'The file pattern (or an array of patterns) to match, for example "package.json" or "*.launch". Exclusion patterns start with \'!\''
                    ),
                    items: { type: ['string'] }
                },
                url: {
                    description: nls.localize(
                        'contributes.jsonValidation.url',
                        "A schema URL ('http:', 'https:') or relative path to the extension folder ('./')."
                    ),
                    type: 'string'
                }
            }
        }
    }
});

const registryExtPoint = ExtensionsRegistry.registerExtensionPoint<IJSONValidationRegistryExtensionPoint[]>({
    extensionPoint: 'jsonValidationRegistry',
    defaultExtensionKind: ['workspace', 'web'],
    jsonSchema: {
        description: nls.localize(
            'contributes.jsonValidationRegistry',
            'Contributes a JSON validation registry. The registry can be a dynamic resource from a filesystem provider and allows associations to change at runtime.'
        ),
        type: 'array',
        items: {
            type: 'object',
            properties: {
                url: {
                    description: nls.localize(
                        'contributes.jsonValidationRegistry.url',
                        "A registry URI or relative path to the extension folder ('./')."
                    ),
                    type: 'string'
                }
            }
        }
    }
});

export class JSONValidationExtensionPoint {
    constructor() {
        configurationExtPoint.setHandler((extensions) => {
            for (const extension of extensions) {
                const extensionValue = extension.value;
                const collector = extension.collector;
                const extensionLocation = extension.description.extensionLocation;

                if (!extensionValue || !Array.isArray(extensionValue)) {
                    collector.error(
                        nls.localize('invalid.jsonValidation', "'configuration.jsonValidation' must be a array")
                    );
                    return;
                }
                extensionValue.forEach((extension) => {
                    if (
                        !isString(extension.fileMatch) &&
                        !(Array.isArray(extension.fileMatch) && extension.fileMatch.every(isString))
                    ) {
                        collector.error(
                            nls.localize(
                                'invalid.fileMatch',
                                "'configuration.jsonValidation.fileMatch' must be defined as a string or an array of strings."
                            )
                        );
                        return;
                    }
                    const uri = extension.url;
                    if (!isString(uri)) {
                        collector.error(
                            nls.localize(
                                'invalid.url',
                                "'configuration.jsonValidation.url' must be a URL or relative path"
                            )
                        );
                        return;
                    }
                    if (uri.startsWith('./')) {
                        try {
                            const colorThemeLocation = resources.joinPath(extensionLocation, uri);
                            if (!resources.isEqualOrParent(colorThemeLocation, extensionLocation)) {
                                collector.warn(
                                    nls.localize(
                                        'invalid.path.1',
                                        "Expected `contributes.{0}.url` ({1}) to be included inside extension's folder ({2}). This might make the extension non-portable.",
                                        configurationExtPoint.name,
                                        colorThemeLocation.toString(),
                                        extensionLocation.path
                                    )
                                );
                            }
                        } catch (e) {
                            collector.error(
                                nls.localize(
                                    'invalid.url.fileschema',
                                    "'configuration.jsonValidation.url' is an invalid relative URL: {0}",
                                    e instanceof Error ? e.message : String(e)
                                )
                            );
                        }
                    } else if (!/^[^:/?#]+:\/\//.test(uri)) {
                        collector.error(
                            nls.localize(
                                'invalid.url.schema',
                                "'configuration.jsonValidation.url' must be an absolute URL or start with './'  to reference schemas located in the extension."
                            )
                        );
                    }
                });
            }
        });

        registryExtPoint.setHandler((extensions) => {
            for (const extension of extensions) {
                const catalogs = extension.value;
                const collector = extension.collector;
                const extensionLocation = extension.description.extensionLocation;

                if (!Array.isArray(catalogs)) {
                    collector.error(
                        nls.localize(
                            'invalid.jsonValidationRegistry',
                            "'configuration.jsonValidationRegistry' must be an array"
                        )
                    );
                    continue;
                }
                for (const catalog of catalogs) {
                    const uri = catalog?.url;
                    if (!isString(uri)) {
                        collector.error(
                            nls.localize(
                                'invalid.jsonValidationRegistry.url',
                                "'configuration.jsonValidationRegistry.url' must be a URI or relative path"
                            )
                        );
                        continue;
                    }
                    if (uri.startsWith('./')) {
                        try {
                            const catalogLocation = resources.joinPath(extensionLocation, uri);
                            if (!resources.isEqualOrParent(catalogLocation, extensionLocation)) {
                                collector.warn(
                                    nls.localize(
                                        'invalid.jsonValidationRegistry.path',
                                        "Expected `contributes.{0}.url` ({1}) to be included inside extension's folder ({2}). This might make the extension non-portable.",
                                        registryExtPoint.name,
                                        catalogLocation.toString(),
                                        extensionLocation.path
                                    )
                                );
                            }
                        } catch (e) {
                            collector.error(
                                nls.localize(
                                    'invalid.jsonValidationRegistry.fileschema',
                                    "'configuration.jsonValidationRegistry.url' is an invalid relative URI: {0}",
                                    e instanceof Error ? e.message : String(e)
                                )
                            );
                        }
                    } else if (!/^[^:/?#]+:\/\//.test(uri)) {
                        collector.error(
                            nls.localize(
                                'invalid.jsonValidationRegistry.schema',
                                "'configuration.jsonValidationRegistry.url' must be an absolute URI or start with './' to reference a registry located in the extension."
                            )
                        );
                    }
                }
            }
        });
    }
}

class JSONValidationDataRenderer extends Disposable implements IExtensionFeatureTableRenderer {
    readonly type = 'table';

    shouldRender(manifest: IExtensionManifest): boolean {
        return !!manifest.contributes?.jsonValidation;
    }

    render(manifest: IExtensionManifest): IRenderedData<ITableData> {
        const contrib = manifest.contributes?.jsonValidation || [];
        if (!contrib.length) {
            return { data: { headers: [], rows: [] }, dispose: () => {} };
        }

        const headers = [nls.localize('fileMatch', 'File Match'), nls.localize('schema', 'Schema')];

        const rows: IRowData[][] = contrib.map((v) => {
            return [
                new MarkdownString().appendMarkdown(
                    `\`${Array.isArray(v.fileMatch) ? v.fileMatch.join(', ') : v.fileMatch}\``
                ),
                v.url
            ];
        });

        return { data: { headers, rows }, dispose: () => {} };
    }
}

Registry.as<IExtensionFeaturesRegistry>(Extensions.ExtensionFeaturesRegistry).registerExtensionFeature({
    id: 'jsonValidation',
    label: nls.localize('jsonValidation', 'JSON Validation'),
    access: { canToggle: false },
    renderer: new SyncDescriptor(JSONValidationDataRenderer)
});
