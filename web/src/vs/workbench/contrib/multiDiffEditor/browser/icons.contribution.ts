/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '@vswork/core/common/codicons.js';
import { localize } from '@vswork/core/nls.js';
import { registerIcon } from '@vswork/platform/theme/common/iconRegistry.js';

export const MultiDiffEditorIcon = registerIcon(
    'multi-diff-editor-label-icon',
    Codicon.diffMultiple,
    localize('multiDiffEditorLabelIcon', 'Icon of the multi diff editor label.')
);
