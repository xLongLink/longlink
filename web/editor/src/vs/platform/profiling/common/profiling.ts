/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface IV8Profile {
    nodes: IV8ProfileNode[];
    samples?: number[];
    timeDeltas?: number[];
    startTime: number;
    endTime: number;
}

export interface IV8ProfileNode {
    id: number;
    hitCount?: number;
    children?: number[];
    callFrame: IV8CallFrame;
    deoptReason?: string;
    positionTicks?: { line: number; ticks: number }[];
}

export interface IV8CallFrame {
    url: string;
    scriptId: string;
    functionName: string;
    lineNumber: number;
    columnNumber: number;
}
