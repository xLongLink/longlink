/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '@/vs/base/common/codicons.js';
import { themeColorFromId, ThemeIcon } from '@/vs/base/common/themables.js';

interface IssueState {
    readonly state: 'open' | 'closed';
    readonly stateReason?: 'completed' | 'not_planned' | 'duplicate' | 'reopened';
}

/** Computes the shared issue glyph and state color used by chat/session pills. */
export function computeIssueIcon(state: IssueState['state'], stateReason: IssueState['stateReason']): ThemeIcon {
    if (state === 'open') {
        return { ...Codicon.issues, color: themeColorFromId('charts.green') };
    }
    if (stateReason === 'not_planned' || stateReason === 'duplicate') {
        return { ...Codicon.issueClosed, color: themeColorFromId('descriptionForeground') };
    }
    return { ...Codicon.issueClosed, color: themeColorFromId('charts.purple') };
}

/** Open or unresolved issues take priority over completed issues, then discarded issues. */
export function computeAggregateIssueIcon(
    issues: readonly (IssueState | undefined)[]
): ThemeIcon {
    if (issues.length === 0 || issues.some((issue) => !issue || issue.state === 'open')) {
        return computeIssueIcon('open', undefined);
    }
    const allDiscarded = issues.every(
        (issue) => issue?.stateReason === 'not_planned' || issue?.stateReason === 'duplicate'
    );
    return computeIssueIcon('closed', allDiscarded ? 'not_planned' : 'completed');
}
