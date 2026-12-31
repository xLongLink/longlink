/* SPDX-License-Identifier: MIT */

import type { Conflict } from '../../../../../../protocol.js';
export type { Conflict };

export function resolveConflict(
    conflict: Conflict,
    side: 'current' | 'incoming' | 'both',
    read: (start: number, endExclusive: number) => string
) {
    const { start, base, separator, end } = conflict;
    return (side === 'incoming' ? '' : read(start + 1, base ?? separator)) +
        (side === 'current' ? '' : read(separator + 1, end));
}
