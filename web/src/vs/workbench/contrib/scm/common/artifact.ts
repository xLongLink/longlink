/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from '@vswork/core/common/event.js';
import { ThemeIcon } from '@vswork/core/common/themables.js';
import { URI } from '@vswork/core/common/uri.js';
import { Command } from '@vswork/editor/common/languages.js';

import { ISCMRepository } from '@/vs/workbench/contrib/scm/common/scm.js';

export interface ISCMArtifactProvider {
    readonly onDidChangeArtifacts: Event<string[]>;
    provideArtifactGroups(): Promise<ISCMArtifactGroup[] | undefined>;
    provideArtifacts(group: string): Promise<ISCMArtifact[] | undefined>;
}

export interface ISCMArtifactGroup {
    readonly id: string;
    readonly name: string;
    readonly icon?: URI | { light: URI; dark: URI } | ThemeIcon;
    readonly supportsFolders?: boolean;
}

export interface ISCMArtifact {
    readonly id: string;
    readonly name: string;
    readonly description?: string;
    readonly icon?: URI | { light: URI; dark: URI } | ThemeIcon;
    readonly timestamp?: number;
    readonly command?: Command;
}

export interface SCMArtifactGroupTreeElement {
    readonly repository: ISCMRepository;
    readonly artifactGroup: ISCMArtifactGroup;
    readonly type: 'artifactGroup';
}

export interface SCMArtifactTreeElement {
    readonly repository: ISCMRepository;
    readonly group: ISCMArtifactGroup;
    readonly artifact: ISCMArtifact;
    readonly hideTimestamp: boolean;
    readonly type: 'artifact';
}
