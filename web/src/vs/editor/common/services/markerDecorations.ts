/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from '@vswork/core/common/event.js';
import { IDisposable } from '@vswork/core/common/lifecycle.js';
import { URI } from '@vswork/core/common/uri.js';
import { createDecorator } from '@vswork/platform/instantiation/common/instantiation.js';
import { IMarker } from '@vswork/platform/markers/common/markers.js';

import { Range } from '@/vs/editor/common/core/range.js';
import { IModelDecoration, ITextModel } from '@/vs/editor/common/model.js';

export const IMarkerDecorationsService = createDecorator<IMarkerDecorationsService>('markerDecorationsService');

export interface IMarkerLimit {
    /**
     * Are the marker sources (ie. diagnostics) for a model truncated?
     */
    readonly isMarkersSourceTruncated: boolean;
    /**
     * Are the marker decorations for a model truncated?
     */
    readonly isMarkersTruncated: number | undefined;
}

export interface IMarkerDecorationsService {
    readonly _serviceBrand: undefined;

    readonly onDidChangeMarker: Event<ITextModel>;

    /**
     * Fires when diagnostics truncation state changes or when the marker limit exceeded state changes.
     */
    readonly onDidChangeMarkerLimit: Event<ITextModel>;

    getMarker(uri: URI, decoration: IModelDecoration): IMarker | null;

    getLiveMarkers(uri: URI): [Range, IMarker][];

    /**
     * Returns the marker limit state for a model.
     */
    getMarkerLimits(uri: URI): IMarkerLimit | undefined;

    addMarkerSuppression(uri: URI, range: Range): IDisposable;
}
