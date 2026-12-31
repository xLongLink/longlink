/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter } from '@vswork/core/common/event.js';
import { IDisposable } from '@vswork/core/common/lifecycle.js';
import { basename, normalize } from '@vswork/core/common/path.js';
import { extUri, IExtUri } from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import {
    IFormatterChangeEvent,
    ILabelService,
    IWorkspaceLabelDecorator,
    ResourceLabelFormatter,
    ResourceLabelFormatting,
    ResourceLabelTemplateFormatter,
    Verbosity
} from '@vswork/platform/label/common/label.js';
import { IWorkspace, IWorkspaceIdentifier } from '@vswork/platform/workspace/common/workspace.js';

import { ResourceLabelTemplate } from '../../../../../../src/vs/workbench/services/label/common/resourceLabelTemplate.js';

function isTemplateFormatter(
    formatter: ResourceLabelFormatter | ResourceLabelTemplateFormatter
): formatter is ResourceLabelTemplateFormatter {
    return URI.isUri(formatter.home);
}

export class MockLabelService implements ILabelService {
    _serviceBrand: undefined;
    private formatters: (ResourceLabelFormatter | ResourceLabelTemplateFormatter)[] = [];
    private readonly _onDidChangeFormatters = new Emitter<IFormatterChangeEvent>();
    readonly onDidChangeFormatters = this._onDidChangeFormatters.event;

    constructor(private readonly uriExt: IExtUri = extUri) {}

    registerCachedFormatter(formatter: ResourceLabelFormatter): IDisposable {
        return this.registerFormatter(formatter);
    }
    getUriLabel(resource: URI, _options?: { relative?: boolean | undefined; noPrefix?: boolean | undefined }): string {
        const formatter = this.findHomeFormatter(resource);
        if (formatter) {
            const relativePath = resource.path.slice(formatter.home.path.length).replace(/^\//, '');
            return relativePath ? `${formatter.formatting.label}/${relativePath}` : formatter.formatting.label;
        }
        return normalize(resource.fsPath);
    }
    getUriBasenameLabel(resource: URI): string {
        return basename(resource.fsPath);
    }
    getWorkspaceLabel(
        _workspace: URI | IWorkspaceIdentifier | IWorkspace,
        _options?: { verbose?: Verbosity; withLocation?: boolean }
    ): string {
        return '';
    }
    getFolderLocationLabel(_folder: URI): string | undefined {
        return undefined;
    }
    registerWorkspaceLabelDecorator(_decorator: IWorkspaceLabelDecorator): IDisposable {
        return { dispose: () => {} };
    }
    getHostLabel(_scheme: string, _authority?: string): string {
        return '';
    }
    public getHostTooltip(): string | undefined {
        return '';
    }
    getSeparator(_scheme: string, _authority?: string): '/' | '\\' {
        return '/';
    }
    registerFormatter(formatter: ResourceLabelFormatter | ResourceLabelTemplateFormatter): IDisposable {
        this.formatters.push(formatter);
        const scheme = isTemplateFormatter(formatter) ? formatter.home.scheme : formatter.scheme;
        this._onDidChangeFormatters.fire({ scheme });
        const changeListener = isTemplateFormatter(formatter)
            ? formatter.onDidChangeFormatting(() => this._onDidChangeFormatters.fire({ scheme }))
            : undefined;
        return {
            dispose: () => {
                changeListener?.dispose();
                this.formatters = this.formatters.filter((candidate) => candidate !== formatter);
                this._onDidChangeFormatters.fire({ scheme });
            }
        };
    }

    get formatterCount(): number {
        return this.formatters.length;
    }

    getUriHome(resource: URI): URI | undefined {
        const formatter = this.findHomeFormatter(resource);
        return formatter?.home;
    }

    private findHomeFormatter(
        resource: URI
    ): { readonly home: URI; readonly formatting: ResourceLabelFormatting } | undefined {
        let result: { readonly home: URI; readonly formatting: ResourceLabelFormatting } | undefined;
        for (const formatter of this.formatters) {
            if (!formatter.home) {
                continue;
            }
            let candidate: { readonly home: URI; readonly formatting: ResourceLabelFormatting } | undefined;
            if (isTemplateFormatter(formatter)) {
                const templateMatch = new ResourceLabelTemplate(formatter.home).match(resource, this.uriExt);
                if (!templateMatch) {
                    continue;
                }
                const formatting = formatter.formatting({
                    resource,
                    home: templateMatch.home,
                    parameters: templateMatch.parameters
                });
                if (formatting) {
                    candidate = { home: templateMatch.home, formatting };
                }
            } else if (
                formatter.scheme === resource.scheme &&
                (!formatter.authority || formatter.authority === resource.authority) &&
                this.uriExt.isEqualOrParent(resource, resource.with({ path: formatter.home }))
            ) {
                candidate = {
                    home: resource.with({ path: formatter.home, query: null, fragment: null }),
                    formatting: formatter.formatting
                };
            }
            if (candidate && (!result || candidate.home.path.length > result.home.path.length)) {
                result = candidate;
            }
        }
        return result;
    }
}
