/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DataTransfers } from '@vswork/core/browser/dnd.js';
import { Schemas } from '@vswork/core/common/network.js';
import { isStringArray } from '@vswork/core/common/types.js';
import { URI } from '@vswork/core/common/uri.js';
import { CodeDataTransfers, getPathForFile } from '@vswork/platform/dnd/browser/dnd.js';

import { ITerminalInstance, TerminalDataTransfers } from '@/vs/workbench/contrib/terminal/browser/terminal.js';

export interface ITerminalUriMetadata {
    title?: string;
    commandId?: string;
    commandLine?: string;
}

export function parseTerminalUri(resource: URI): ITerminalIdentifier {
    const [, workspaceId, instanceId] = resource.path.split('/');
    if (!workspaceId || !Number.parseInt(instanceId)) {
        throw new Error(`Could not parse terminal uri for resource ${resource.toString()}`);
    }
    return { workspaceId, instanceId: Number.parseInt(instanceId) };
}

export function getTerminalUri(workspaceId: string, instanceId: number, title?: string, commandId?: string): URI {
    const params = new URLSearchParams();
    if (commandId) {
        params.set('command', commandId);
    }
    return URI.from({
        scheme: Schemas.vscodeTerminal,
        path: `/${workspaceId}/${instanceId}`,
        fragment: title || undefined,
        query: commandId ? params.toString() : undefined
    });
}

export interface ITerminalIdentifier {
    workspaceId: string;
    instanceId: number | undefined;
}

export interface IPartialDragEvent {
    dataTransfer: Pick<DataTransfer, 'getData'> | null;
}

export function getTerminalResourcesFromDragEvent(event: IPartialDragEvent): URI[] | undefined {
    const resources = event.dataTransfer?.getData(TerminalDataTransfers.Terminals);
    const entries = resources ? parseDroppedStrings(resources) : undefined;
    return entries?.length ? entries.map((entry) => URI.parse(entry)) : undefined;
}

export function parseDroppedStrings(data: string): string[] {
    try {
        const entries: unknown = JSON.parse(data);
        if (isStringArray(entries)) {
            return entries;
        }
    } catch {
        // Ignore malformed transfer data.
    }
    return [];
}

export function getDroppedResource(transfer: DataTransfer): URI | undefined {
    const resources = transfer.getData(DataTransfers.RESOURCES);
    const resource = resources && parseDroppedStrings(resources)[0];
    if (resource) {
        return URI.parse(resource);
    }
    const files = transfer.getData(CodeDataTransfers.FILES);
    const path = (files && parseDroppedStrings(files)[0]) || (transfer.files[0] && getPathForFile(transfer.files[0]));
    return path ? URI.file(path) : undefined;
}

export function getInstanceFromResource<T extends Pick<ITerminalInstance, 'resource'>>(
    instances: T[],
    resource: URI | undefined
): T | undefined {
    if (resource) {
        for (const instance of instances) {
            // Note that the URI's workspace and instance id might not originally be from this window
            // Don't bother checking the scheme and assume instances only contains terminals
            if (instance.resource.path === resource.path) {
                return instance;
            }
        }
    }
    return undefined;
}
