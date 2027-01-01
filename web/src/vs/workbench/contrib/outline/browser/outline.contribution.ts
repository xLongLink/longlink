/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from '@vswork/core/nls.js';
import {
    Extensions as ConfigurationExtensions,
    IConfigurationRegistry
} from '@vswork/platform/configuration/common/configurationRegistry.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';

import { OutlineConfigKeys } from '@/vs/workbench/services/outline/browser/outline.js';

Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration).registerConfiguration({
    id: 'outline',
    order: 117,
    title: localize('symbolConfigurationTitle', 'Document Symbols'),
    type: 'object',
    properties: {
        [OutlineConfigKeys.icons]: {
            description: localize('outline.showIcons', 'Render document symbols with icons.'),
            type: 'boolean',
            default: true
        },
        [OutlineConfigKeys.problemsEnabled]: {
            markdownDescription: localize(
                'outline.showProblem',
                'Show errors and warnings on document symbols. Overwritten by {0} when it is off.',
                '`#problems.visibility#`'
            ),
            type: 'boolean',
            default: true
        },
        [OutlineConfigKeys.problemsColors]: {
            markdownDescription: localize(
                'outline.problem.colors',
                'Use colors for errors and warnings on document symbols. Overwritten by {0} when it is off.',
                '`#problems.visibility#`'
            ),
            type: 'boolean',
            default: true
        },
        [OutlineConfigKeys.problemsBadges]: {
            markdownDescription: localize(
                'outline.problems.badges',
                'Use badges for errors and warnings on document symbols. Overwritten by {0} when it is off.',
                '`#problems.visibility#`'
            ),
            type: 'boolean',
            default: true
        }
    }
});
