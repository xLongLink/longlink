/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface PerformanceMark {
    readonly name: string;
    readonly startTime: number;
}

export function mark(name: string, options?: { startTime?: number }): void {
    performance.mark(name, options);
}

export function clearMarks(name?: string): void {
    performance.clearMarks(name);
}

export function getMarks(): PerformanceMark[] {
    const origin = performance.timeOrigin;
    const marks = [{ name: 'code/timeOrigin', startTime: Math.round(origin) }];
    for (const entry of performance.getEntriesByType('mark')) {
        marks.push({ name: entry.name, startTime: Math.round(origin + entry.startTime) });
    }
    return marks;
}
