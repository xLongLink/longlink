/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from '@vswork/core/nls.js';
import { registerColor } from '@vswork/platform/theme/common/colorRegistry.js';

registerColor(
    'gitDecoration.addedResourceForeground',
    { light: '#587c0c', dark: '#81b88b', hcDark: '#a1e3ad', hcLight: '#374e06' },
    localize('colors.added', 'Color for added resources.')
);
registerColor(
    'gitDecoration.modifiedResourceForeground',
    { light: '#895503', dark: '#E2C08D', hcDark: '#E2C08D', hcLight: '#895503' },
    localize('colors.modified', 'Color for modified resources.')
);
registerColor(
    'gitDecoration.deletedResourceForeground',
    { light: '#ad0707', dark: '#c74e39', hcDark: '#c74e39', hcLight: '#ad0707' },
    localize('colors.deleted', 'Color for deleted resources.')
);
registerColor(
    'gitDecoration.renamedResourceForeground',
    { light: '#007100', dark: '#73C991', hcDark: '#73C991', hcLight: '#007100' },
    localize('colors.renamed', 'Color for renamed or copied resources.')
);
registerColor(
    'gitDecoration.untrackedResourceForeground',
    { light: '#007100', dark: '#73C991', hcDark: '#73C991', hcLight: '#007100' },
    localize('colors.untracked', 'Color for untracked resources.')
);
registerColor(
    'gitDecoration.ignoredResourceForeground',
    { light: '#8E8E90', dark: '#8C8C8C', hcDark: '#A7A8A9', hcLight: '#8e8e90' },
    localize('colors.ignored', 'Color for ignored resources.')
);
registerColor(
    'gitDecoration.stageModifiedResourceForeground',
    { light: '#895503', dark: '#E2C08D', hcDark: '#E2C08D', hcLight: '#895503' },
    localize('colors.stageModified', 'Color for modified resources which have been staged.')
);
registerColor(
    'gitDecoration.stageDeletedResourceForeground',
    { light: '#ad0707', dark: '#c74e39', hcDark: '#c74e39', hcLight: '#ad0707' },
    localize('colors.stageDeleted', 'Color for deleted resources which have been staged.')
);
registerColor(
    'gitDecoration.conflictingResourceForeground',
    { light: '#ad0707', dark: '#e4676b', hcDark: '#c74e39', hcLight: '#ad0707' },
    localize('colors.conflict', 'Color for resources with conflicts.')
);
registerColor(
    'gitDecoration.submoduleResourceForeground',
    { light: '#1258a7', dark: '#8db9e2', hcDark: '#8db9e2', hcLight: '#1258a7' },
    localize('colors.submodule', 'Color for submodule resources.')
);
registerColor(
    'git.blame.editorDecorationForeground',
    {
        light: 'editorInlayHint.foreground',
        dark: 'editorInlayHint.foreground',
        hcDark: 'editorInlayHint.foreground',
        hcLight: 'editorInlayHint.foreground'
    },
    localize('colors.blameEditorDecoration', 'Color for the blame editor decoration.')
);
