/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import '@/ui/base/severityIcon/media/severityIcon.css';
import { Codicon } from '@vswork/core/common/codicons.js';
import Severity from '@vswork/core/common/severity.js';
import { ThemeIcon } from '@vswork/core/common/themables.js';

export const SeverityIcon = {
    className(severity: Severity): string {
        switch (severity) {
            case Severity.Ignore:
                return 'severity-ignore ' + ThemeIcon.asClassName(Codicon.info);
            case Severity.Info:
                return ThemeIcon.asClassName(Codicon.info);
            case Severity.Warning:
                return ThemeIcon.asClassName(Codicon.warning);
            case Severity.Error:
                return ThemeIcon.asClassName(Codicon.error);
            default:
                return '';
        }
    }
};
